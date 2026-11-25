import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkApiBaseUrl,
  checkBuildEnv,
  findSecrets,
  secretValues,
  type Manifest,
} from './package-checks.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'dist');
const OUTPUT = join(ROOT, 'heads-up.ehpk');
const SDK_VERSION = '0.0.16';

async function runCli(packageName: string, binName: string, args: string[]): Promise<void> {
  const packageUrl = import.meta.resolve(packageName + '/package.json');
  const { bin } = JSON.parse(await readFile(new URL(packageUrl), 'utf8')) as {
    bin: Record<string, string>;
  };
  const entry = bin[binName];
  if (!entry) throw new Error(`No ${binName} executable declared by ${packageName}`);

  // Run the JavaScript entry point with Node on every platform.
  const script = fileURLToPath(new URL(entry, packageUrl));
  execFileSync(process.execPath, [script, ...args], { cwd: ROOT, stdio: 'inherit' });
}

function fail(problems: string[]): never {
  console.error(`Refusing to package:\n- ${problems.join('\n- ')}`);
  console.error('Export the VITE_ variables in the shell; .env files are not read by this script.');
  process.exit(1);
}

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
}

const manifest = JSON.parse(await readFile(join(ROOT, 'app.json'), 'utf8')) as Manifest;
const envProblems = [
  ...checkApiBaseUrl(process.env.VITE_API_BASE_URL, manifest),
  ...checkBuildEnv(process.env),
];
if (envProblems.length > 0) fail(envProblems);

await runCli('vite', 'vite', ['build', '--mode', 'production']);

const secretProblems = (
  await Promise.all(
    (await listFiles(DIST)).map(async (file) =>
      findSecrets(file, await readFile(file, 'utf8'), secretValues(process.env)),
    ),
  )
).flat();
if (secretProblems.length > 0) fail(secretProblems);

await runCli('@evenrealities/evenhub-cli', 'evenhub', [
  'pack',
  'app.json',
  'dist',
  '-o',
  OUTPUT,
  '--sdk-ver',
  SDK_VERSION,
]);
