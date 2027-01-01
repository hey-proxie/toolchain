/** No secret leaves in a document: values of secret-named variables, and credentials inside a URL, are replaced (HEY-683). */
export type Env = Record<string, string | undefined>;

const SECRET_NAME = /TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|(?:^|_)(?:KEY|AUTH|PAT)(?:_|$)|APIKEY/i;
/** Shorter values (`1`, `true`) are no secret, and replacing them would eat the document. */
const SHORTEST_SECRET = 6;
const URL_CREDENTIALS = /\b([a-z][a-z0-9+.-]*:\/\/)[^/\s"@]+@/gi;

/** `document` with every string in it cleaned. */
export function redact<T>(document: T, env: Env): T {
  const secrets = Object.entries(env)
    .flatMap(([name, value]) => (value !== undefined && value.length >= SHORTEST_SECRET && SECRET_NAME.test(name) ? [{ name, value }] : []))
    .sort((left, right) => right.value.length - left.value.length);
  const clean = (text: string): string =>
    secrets.reduce((left, { name, value }) => left.replaceAll(value, `<${name}>`), text).replace(URL_CREDENTIALS, "$1<redacted>@");
  return JSON.parse(JSON.stringify(document, (_key, value: unknown) => (typeof value === "string" ? clean(value) : value))) as T;
}
