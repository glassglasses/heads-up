export interface DemoLine {
  afterMs: number;
  text: string;
}

export const DEMO_SCRIPT: readonly DemoLine[] = [
  { afterMs: 1_500, text: 'so how was the conference last week' },
  { afterMs: 3_000, text: 'honestly everyone kept talking about Solana and the ETF news' },
  { afterMs: 13_000, text: 'yeah and Nvidia earnings are coming up too' },
  { afterMs: 13_000, text: 'did you see what Hyperliquid did this morning' },
  { afterMs: 13_000, text: 'can you send me the link to the slides later' },
];

export function playDemo(
  say: (text: string) => void,
  schedule: (run: () => void, ms: number) => unknown = (run, ms) => setTimeout(run, ms),
): void {
  let elapsed = 0;
  for (const line of DEMO_SCRIPT) {
    elapsed += line.afterMs;
    schedule(() => say(line.text), elapsed);
  }
}

export function demoRequested(search: string): boolean {
  return new URLSearchParams(search).get('demo') === '1';
}
