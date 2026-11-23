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

execFileSync('pnpm', ['exec', 'vite', 'build', '--mode', 'production'], {
  cwd: ROOT,
  stdio: 'inherit',
});

const secretProblems = (
  await Promise.all(
    (await listFiles(DIST)).map(async (file) =>
      findSecrets(file, await readFile(file, 'utf8'), secretValues(process.env)),
    ),
  )
).flat();
if (secretProblems.length > 0) fail(secretProblems);

execFileSync(
  'pnpm',
  ['exec', 'evenhub', 'pack', 'app.json', 'dist', '-o', OUTPUT, '--sdk-ver', SDK_VERSION],
  { cwd: ROOT, stdio: 'inherit' },
);
