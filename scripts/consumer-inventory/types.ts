/** The shapes of the consumer inventory (HEY-681). Every list in them is sorted by code unit, so the same input writes the same bytes. */

export type RepositoryState = "read" | "absent" | "inaccessible" | "archived" | "empty" | "out-of-scope";

/** One repository as a collector hands it to the reader: its text files at one commit, or why there are none. */
export type RepositorySource = {
  name: string;
  state: RepositoryState;
  reason: string | null;
  defaultBranch: string | null;
  /** `null` for a folder that is not a git checkout, such as a fixture. */
  commit: string | null;
  files: Map<string, string>;
  /** Files that were listed and not read, such as one over the size limit. */
  notRead: { file: string; reason: string }[];
  /** A file at another ref of this repository, or `null` when that ref is not here. */
  readAt?: (ref: string, path: string) => string | null;
};

export type UseKind =
  | "import" | "re-export" | "subpath" | "dist-path" | "tsconfig-extends" | "local-wrapper" | "npm-script" | "npx" | "npm-install"
  | "workflow-command" | "reusable-workflow" | "generated-file" | "action-template" | "test-asserts-name" | "name-in-code"
  | "config-text" | "document" | "environment-variable" | "verdict-line" | "comment";

/** `fixture` is data a test reads: neither run nor a record of the past. */
export type UseStatus = "executed" | "historical" | "documentation" | "fixture";

export type Use = {
  kind: UseKind;
  status: UseStatus;
  file: string;
  line: number;
  commit: string | null;
  /** The export, bin or shared workflow used, such as `rstest-config`. */
  subpath: string | null;
  /** For a use through a local wrapper: the wrapper's path. */
  via: string | null;
};

export type UseGroup =
  | "test-config" | "build-presets" | "verdict" | "cli-helpers" | "guard-libraries" | "policy-generation" | "workflows-only";

export type Resolution = { lockfile: string; importer: string; version: string; peers: string | null };

export type Declaration = {
  package: string;
  range: string;
  dependencyKind: "dependencies" | "devDependencies" | "optionalDependencies" | "peerDependencies";
  resolved: Resolution[] | null;
  /** Why `resolved` is `null`. */
  unresolvedReason: string | null;
};

export type Manifest = {
  path: string;
  name: string | null;
  private: boolean;
  fixture: boolean;
  packageManager: string | null;
  engines: Record<string, string>;
  toolchain: Declaration[];
  /** Overrides in this manifest that name a toolchain package. */
  overrides: Record<string, string>;
};

/** A copy of the toolchain that some other package asks for. */
export type IndirectVersion = { lockfile: string; package: string; version: string; via: string };

export type CalledFile = { path: string; followed: boolean; reason: string | null };

export type WorkflowJob = {
  id: string;
  name: string | null;
  uses: string | null;
  pin: "sha" | "tag-or-branch" | "local" | null;
  with: Record<string, string>;
  needs: string[];
  /** Local composite actions and reusable workflows this job reaches, followed. */
  calls: CalledFile[];
};

export type Workflow = {
  file: string;
  name: string | null;
  kind: "workflow" | "composite-action";
  origin: "calls-shared" | "generated" | "local-copy" | "local";
  triggers: string[];
  jobs: WorkflowJob[];
  parseError: string | null;
};

export type Dependabot = { generated: boolean; extraConfig: boolean; updates: { ecosystem: string; directories: string[] }[] } | null;

export type RepositoryRecord = {
  name: string;
  state: RepositoryState;
  reason: string | null;
  defaultBranch: string | null;
  commit: string | null;
  roles: string[];
  workspaceLayout: "none" | "single" | "nested" | "workspace";
  lockfiles: string[];
  manifests: Manifest[];
  indirectVersions: IndirectVersion[];
  uses: Use[];
  useGroups: UseGroup[];
  workflows: Workflow[];
  /** Check names a ruleset FILE in the repository asks for. Not a reading of live branch protection. */
  requiredChecksInFiles: { file: string; contexts: string[] }[];
  releaseGates: { file: string; job: string; needs: string[]; with: Record<string, string> }[];
  dependabot: Dependabot;
  branchProtection: "not-read";
  trustSettings: "not-read";
  rollout: { included: boolean; reason: string };
  notRead: { file: string; reason: string }[];
};

export type Constraint = { repository: string; file: string; line: number; contains: string; constraint: string };

export type Records = {
  exceptions: { repository: string; difference: "package-version" | "workflow-pin" | "configuration"; subject?: string; reason: string }[];
  constraints: Constraint[];
};

export type Difference = { repository: string; where: string; subject: string; value: string; common: string };

export type Differences = {
  packageVersion: Difference[];
  workflowPin: Difference[];
  configuration: Difference[];
  intendedExceptions: (Difference & { difference: string; reason: string })[];
};

export type Reference = {
  takenOn: string;
  repositories: { name: string; commit: string | null; manifests: Record<string, string>; workflows: Record<string, string[]> }[];
};

export type ReferenceDifference = { repository: string; subject: string; reference: string; found: string; cause: string };

export type Inventory = {
  schema: 1;
  repositories: RepositoryRecord[];
  differences: Differences;
  constraints: (Constraint & { holds: boolean | null })[];
  referenceDifferences: ReferenceDifference[] | null;
};
