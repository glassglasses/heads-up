export interface DemoLine {
  afterMs: number;
  text: string;
}

export const DEMO_MARKER_PREFIX = '[heads-up demo] line ';

export const DEMO_SCRIPT: readonly DemoLine[] = [
  { afterMs: 1_500, text: 'so how was the conference last week' },
  { afterMs: 3_000, text: 'honestly everyone kept talking about Solana and the ETF news' },
  { afterMs: 13_000, text: 'yeah and Nvidia earnings are coming up too' },
  { afterMs: 13_000, text: 'did you see what Hyperliquid did this morning' },
  { afterMs: 13_000, text: 'can you send me the link to the slides later' },
  { afterMs: 6_000, text: 'what are the odds on PSG' },
];

export interface PlayOptions {
  schedule?: (run: () => void, ms: number) => unknown;
  onLine?: (index: number) => void;
}

export function playDemo(say: (text: string) => void, options: PlayOptions = {}): void {
  const schedule = options.schedule ?? ((run, ms) => setTimeout(run, ms));
  let elapsed = 0;
  DEMO_SCRIPT.forEach((line, index) => {
    elapsed += line.afterMs;
    schedule(() => {
      options.onLine?.(index);
      say(line.text);
    }, elapsed);
  });
}

export function demoRequested(search: string): boolean {
  return new URLSearchParams(search).get('demo') === '1';
}
