/**
 * A reusable workflow of another repository, read at the ref it is called at from `raw.githubusercontent.com`, with no token.
 */
const ATTEMPTS = 3;
const CALLED = /^([^/]+\/[^/]+)\/([^@]+)@(.+)$/;

export function rawUrlOf(uses: string): string {
  const parts = CALLED.exec(uses);
  if (parts === null) throw new Error(`${uses} is not \`owner/repo/path@ref\`, so it cannot be read`);
  const [, repository, path, ref] = parts;
  return `https://raw.githubusercontent.com/${repository}/${ref}/${path}`;
}

export async function fetchCalled(uses: string, get: typeof fetch = fetch): Promise<string> {
  const url = rawUrlOf(uses);
  let failure = "";
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      const response = await get(url);
      if (response.ok) return await response.text();
      failure = `HTTP ${response.status}`;
    } catch (cause) {
      failure = cause instanceof Error ? cause.message : String(cause);
    }
  }
  throw new Error(`${url} could not be read after ${ATTEMPTS} tries: ${failure}`);
}
