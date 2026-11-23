const AUTOMATION_URL = process.env.SIM_AUTOMATION_URL ?? 'http://localhost:9898';
const DISPLAY_LOG_PREFIX = '[heads-up display] ';
const POLL_MS = 500;
const STEP_TIMEOUT_MS = 30_000;
const TRAP_LINE_DELAY_MS = 15_000;

interface ConsoleEntry {
  id: number;
  message: string;
}

interface Step {
  name: string;
  expect: (screen: string) => boolean;
  before?: () => Promise<void>;
}

async function consoleEntries(): Promise<ConsoleEntry[]> {
  const res = await fetch(`${AUTOMATION_URL}/api/console`);
  if (!res.ok) throw new Error(`simulator console answered ${res.status}`);
  const body = (await res.json()) as { entries?: ConsoleEntry[] };
  return body.entries ?? [];
}

async function screens(): Promise<string[]> {
  return (await consoleEntries())
    .filter((e) => e.message.startsWith(DISPLAY_LOG_PREFIX))
    .map((e) => JSON.parse(e.message.slice(DISPLAY_LOG_PREFIX.length)) as string);
}

async function input(action: string): Promise<void> {
  const res = await fetch(`${AUTOMATION_URL}/api/input`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action }),
  });
  if (!res.ok) throw new Error(`simulator input ${action} answered ${res.status}`);
}

async function waitFor(step: Step, seen: number): Promise<number> {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const all = await screens();
    const index = all.findIndex((screen, i) => i >= seen && step.expect(screen));
    if (index >= 0) return index + 1;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  throw new Error(`timed out waiting for: ${step.name}`);
}

const STEPS: Step[] = [
  { name: 'idle screen while listening', expect: (s) => s.includes('Listening for assets') },
  { name: 'Solana card with a price', expect: (s) => s.includes('SOL') && s.includes(' USD') },
  {
    name: 'confirm screen after a tap',
    before: () => input('click'),
    expect: (s) => s.includes('on Binance testnet?'),
  },
  {
    name: 'confirm cancelled by a swipe',
    before: () => input('down'),
    expect: (s) => s.includes('SOL') && !s.includes('[order]'),
  },
  { name: 'Nvidia card (tokenized stock)', expect: (s) => s.includes('NVDA') },
  { name: 'Hyperliquid card', expect: (s) => s.includes('HYPE') },
];

async function main() {
  const ping = await fetch(`${AUTOMATION_URL}/api/ping`).catch(() => null);
  if (!ping?.ok) {
    throw new Error(
      `simulator automation API not reachable at ${AUTOMATION_URL}; start it with --automation-port and ?demo=1&debug=1`,
    );
  }
  let seen = 0;
  for (const step of STEPS) {
    await step.before?.();
    seen = await waitFor(step, seen);
    console.log(`ok - ${step.name}`);
  }
  await new Promise((resolve) => setTimeout(resolve, TRAP_LINE_DELAY_MS));
  const trap = (await screens()).some((s) => s.includes('LINK'));
  if (trap) throw new Error('the trap sentence about a link produced a LINK card');
  console.log('ok - no card for "send me the link to the slides"');
}

main().catch((err: unknown) => {
  console.error(`not ok - ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
