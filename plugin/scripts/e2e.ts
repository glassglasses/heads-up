// Keep in sync with plugin/src/main.ts (display) and plugin/src/demo.ts (markers).
const DISPLAY_LOG_PREFIX = '[heads-up display] ';
const DEMO_MARKER_PREFIX = '[heads-up demo] line ';

const AUTOMATION_URL = process.env.SIM_AUTOMATION_URL ?? 'http://localhost:9898';
const POLL_MS = 300;
const REQUEST_TIMEOUT_MS = 5_000;
const STEP_TIMEOUT_MS = 20_000;
const TRAP_SETTLE_MS = 4_000;
const LINE = { solana: 1, nvidia: 2, hyperliquid: 3, trap: 4, odds: 5 } as const;

interface ConsoleEntry {
  id: number;
  message: string;
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(`${AUTOMATION_URL}${path}`, {
    ...init,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`simulator ${path} answered ${res.status}`);
  return res;
}

async function entriesSince(id: number): Promise<ConsoleEntry[]> {
  const res = await call(`/api/console?since_id=${id}`);
  const body = (await res.json()) as { entries?: ConsoleEntry[] };
  return (body.entries ?? []).filter((e) => e.id > id);
}

function screenOf(entry: ConsoleEntry): string | null {
  if (!entry.message.startsWith(DISPLAY_LOG_PREFIX)) return null;
  return JSON.parse(entry.message.slice(DISPLAY_LOG_PREFIX.length)) as string;
}

async function input(action: string): Promise<void> {
  await call('/api/input', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action }),
  });
}

async function waitFor(
  name: string,
  after: number,
  match: (entry: ConsoleEntry) => boolean,
): Promise<number> {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const hit = (await entriesSince(after)).find(match);
    if (hit) {
      console.log(`ok - ${name}`);
      return hit.id;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  throw new Error(`timed out waiting for: ${name}`);
}

const screenWith =
  (...parts: string[]) =>
  (entry: ConsoleEntry) => {
    const screen = screenOf(entry);
    return screen !== null && parts.every((part) => screen.includes(part));
  };

const marker = (index: number) => (entry: ConsoleEntry) =>
  entry.message === `${DEMO_MARKER_PREFIX}${index}`;

async function main() {
  await call('/api/ping').catch(() => {
    throw new Error(`simulator automation API not reachable at ${AUTOMATION_URL}`);
  });
  await call('/api/console', { method: 'DELETE' });
  await input('click');

  let at = await waitFor('demo started (needs ?demo=1&debug=1 and scripted mode)', 0, marker(0));
  at = await waitFor('Solana line said', at, marker(LINE.solana));
  at = await waitFor('Solana card with a price', at, screenWith('SOL', ' USD'));
  await input('click');
  at = await waitFor('testnet confirm for SOL', at, screenWith('SOL\non Binance testnet?'));
  await input('up');
  at = await waitFor('amount raised to $100 by a swipe', at, screenWith('Buy $100 SOL'));
  await input('long_press');
  await input('long_press_release');
  at = await waitFor('confirm cancelled by a long press, SOL card back', at, (e) => {
    const screen = screenOf(e);
    return screen !== null && screen.includes('SOL') && !screen.startsWith('order');
  });
  at = await waitFor('Nvidia line said', at, marker(LINE.nvidia));
  at = await waitFor('Nvidia card (tokenized stock)', at, screenWith('NVDA'));
  at = await waitFor('Hyperliquid line said', at, marker(LINE.hyperliquid));
  at = await waitFor('Hyperliquid card', at, screenWith('HYPE'));
  at = await waitFor('trap line said', at, marker(LINE.trap));
  await new Promise((resolve) => setTimeout(resolve, TRAP_SETTLE_MS));
  const cards = (await entriesSince(at)).map(screenOf).filter((s) => s !== null);
  if (cards.some((s) => /^LINK\s/m.test(s))) {
    throw new Error('the trap sentence about a link produced a LINK card');
  }
  console.log('ok - no card for "send me the link to the slides"');
  at = await waitFor('odds question said', at, marker(LINE.odds));
  // What Polymarket lists changes every day: a match, a market or "no open market" all count.
  await waitFor('Polymarket answer on the glasses', at, (e) => {
    return screenOf(e)?.startsWith('Polymarket') === true;
  });
}

main().catch((err: unknown) => {
  console.error(`not ok - ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
