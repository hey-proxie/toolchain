/**
 * What `end-run` and `run-verdict` both need of a run: its API, its jobs and the mark one leaves for the other. No dependency: the runner
 * downloads the whole repository and installs nothing.
 */
const ATTEMPTS = 3;
const END_RUN_STEP = "/actions/end-run@";

export type Env = Record<string, string | undefined>;
export type Deps = { fetch: typeof fetch; log: (line: string) => void; sleep: (ms: number) => Promise<void> };

export type Step = { name: string; conclusion: string | null };
export type Job = {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  started_at: string | null;
  html_url: string;
  runner_name: string | null;
  steps?: Step[];
};

export const realDeps: Deps = { fetch, log: console.log, sleep: (ms) => new Promise((done) => setTimeout(done, ms)) };

export const escapeData = (text: string): string => text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");

export const messageOf = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause));

export const failedSteps = (job: Job): Step[] => (job.steps ?? []).filter(({ conclusion }) => conclusion === "failure");

/** A job that may fail never carries the end-run step, so its failure ends no run. */
export const isEndRunStep = ({ name }: Step): boolean => name.includes(END_RUN_STEP);
export const carriesEndRun = (job: Job): boolean => (job.steps ?? []).some(isEndRunStep);

/** A request to the repository's API with the action's token, tried again when GitHub or the network fails. */
export async function request(env: Env, deps: Deps, path: string, method = "GET"): Promise<Response> {
  const url = `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/${path}`;
  const headers = { authorization: `Bearer ${(env.INPUT_TOKEN ?? "").trim()}`, accept: "application/vnd.github+json" };
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await deps.fetch(url, { method, headers });
      if (response.status < 500 || attempt === ATTEMPTS) return response;
    } catch (cause) {
      if (attempt === ATTEMPTS) throw cause;
    }
    await deps.sleep(attempt * 2000);
  }
}

export async function read(env: Env, deps: Deps, path: string): Promise<unknown> {
  const response = await request(env, deps, path);
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

/** The jobs of this attempt of the run, and the time by GitHub's clock. */
export async function readJobs(env: Env, deps: Deps): Promise<{ jobs: Job[]; now: number }> {
  const jobs: Job[] = [];
  for (let page = 1; ; page += 1) {
    const path = `actions/runs/${env.GITHUB_RUN_ID}/attempts/${env.GITHUB_RUN_ATTEMPT}/jobs?per_page=100&page=${page}`;
    const response = await request(env, deps, path);
    if (!response.ok) throw new Error(`the run's jobs could not be read: HTTP ${response.status}`);
    const body = (await response.json()) as { total_count: number; jobs: Job[] };
    jobs.push(...body.jobs);
    if (jobs.length >= body.total_count || body.jobs.length === 0) return { jobs, now: Date.parse(response.headers.get("date") ?? "") || Date.now() };
  }
}
