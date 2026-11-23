export interface Manifest {
  permissions?: { name?: string; whitelist?: string[] }[];
}

const SECRET_PATTERNS: readonly [string, RegExp][] = [
  ['Anthropic API key', /sk-ant-[A-Za-z0-9_-]{16,}/],
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['Binance key assignment', /BINANCE_TESTNET_(API_KEY|SECRET)\s*[:=]\s*["'][^"']{8,}/],
  ['Deepgram key assignment', /DEEPGRAM_API_KEY\s*[:=]\s*["'][^"']{8,}/],
  ['Finnhub key assignment', /FINNHUB_API_KEY\s*[:=]\s*["'][^"']{8,}/],
];

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]']);

export function checkApiBaseUrl(raw: string | undefined, manifest: Manifest): string[] {
  if (!raw) return ['VITE_API_BASE_URL is not set'];
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return [`VITE_API_BASE_URL is not a URL: ${raw}`];
  }
  const problems: string[] = [];
  if (url.username || url.password) problems.push('VITE_API_BASE_URL must not contain credentials');
  if (url.protocol !== 'https:') problems.push(`VITE_API_BASE_URL must use https: ${raw}`);
  if (LOCAL_HOSTS.has(url.hostname))
    problems.push(`VITE_API_BASE_URL points to this machine: ${raw}`);
  const whitelist = manifest.permissions?.find((p) => p.name === 'network')?.whitelist ?? [];
  if (!whitelist.includes(url.origin)) {
    problems.push(`app.json network whitelist does not include ${url.origin}`);
  }
  return problems;
}

const PLACEHOLDER_KEYS = new Set(['', 'change-me', 'dev-key']);

export function checkBuildEnv(env: Record<string, string | undefined>): string[] {
  const problems: string[] = [];
  if (PLACEHOLDER_KEYS.has(env.VITE_APP_KEY ?? '')) {
    problems.push('VITE_APP_KEY must be set explicitly to the deployed Worker app key');
  }
  if (env.VITE_STT_MODE !== 'deepgram') {
    problems.push(
      'VITE_STT_MODE must be deepgram for a package (scripted mode is for development)',
    );
  }
  return problems;
}

const SECRET_NAME = /(_KEY|_SECRET|_TOKEN)$/;
const SHIPPED_KEYS = new Set(['VITE_APP_KEY']);
const MIN_SECRET_LENGTH = 8;

/** Values of secret-looking environment variables that must never appear in the bundle. */
export function secretValues(env: Record<string, string | undefined>): string[] {
  return Object.entries(env)
    .filter(([name, value]) => SECRET_NAME.test(name) && !SHIPPED_KEYS.has(name) && value)
    .map(([, value]) => value as string)
    .filter((value) => value.length >= MIN_SECRET_LENGTH);
}

export function findSecrets(fileName: string, content: string, values: string[] = []): string[] {
  const byPattern = SECRET_PATTERNS.filter(([, pattern]) => pattern.test(content)).map(
    ([label]) => `${fileName} contains what looks like an ${label}`,
  );
  const byValue = values.some((value) => content.includes(value))
    ? [`${fileName} contains the value of a secret environment variable`]
    : [];
  return [...byPattern, ...byValue];
}
