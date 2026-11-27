import { createMatcher, lexicon } from '@heads-up/detector';
import { describe, expect, it } from 'vitest';
import { DEMO_SCRIPT, demoRequested, playDemo } from './demo.ts';
import { parseOddsAsk } from './odds/subject.ts';

describe('playDemo', () => {
  it('schedules every line at its cumulative offset', () => {
    const scheduled: [string, number][] = [];
    const lines: number[] = [];
    playDemo(() => {}, {
      schedule: (run, ms) => {
        scheduled.push([String(ms), ms]);
        run();
      },
      onLine: (index) => lines.push(index),
    });
    expect(lines).toEqual(DEMO_SCRIPT.map((_, i) => i));
    const offsets = DEMO_SCRIPT.reduce<number[]>(
      (acc, line) => [...acc, (acc.at(-1) ?? 0) + line.afterMs],
      [],
    );
    expect(scheduled.map(([, ms]) => ms)).toEqual(offsets);
  });

  it('mentions three assets and one trap with the real lexicon', () => {
    const matcher = createMatcher([...lexicon]);
    const found = DEMO_SCRIPT.flatMap((line) => matcher.match(line.text).map((d) => d.symbol));
    expect(found).toEqual(['SOL', 'NVDA', 'HYPE']);
  });

  it('ends on a question about the odds on PSG', () => {
    expect(parseOddsAsk(DEMO_SCRIPT.at(-1)?.text ?? '')).toEqual({
      kind: 'subject',
      subject: 'psg',
    });
  });
});

describe('demoRequested', () => {
  it('is enabled by demo=1 only', () => {
    expect([demoRequested('?demo=1'), demoRequested('?demo=0'), demoRequested('')]).toEqual([
      true,
      false,
      false,
    ]);
  });
});
