import { describe, expect, it } from 'vitest';
import { parseOddsAsk, subjectFrom } from './subject.ts';

describe('parseOddsAsk', () => {
  it.each([
    ['What are the odds on PSG?', 'psg'],
    ['odds on the next PSG match', 'psg'],
    ['Odds on Paris Saint-Germain winning tonight.', 'paris saint germain'],
    ['what are the odds for the Lakers game tonight', 'lakers'],
    ['odds on P S G', 'psg'],
    ["odds on Arsenal's next game", 'arsenal'],
    ['Odds on Olympique de Marseille, please', 'olympique de marseille'],
    ['odds on Deportivo Alavés against Real Madrid', 'deportivo alaves'],
    ['I had odds on one thing, but what are the odds on Real Madrid', 'real madrid'],
    [
      'odds on the government shutting down again before christmas',
      'government shutting down again',
    ],
  ])('reads %j as a query about %j', (text, subject) => {
    expect(parseOddsAsk(text)).toEqual({ kind: 'subject', subject });
  });

  it.each([
    'the odds of that are low',
    'I like those odds',
    'what are the odds on that',
    'odds on it, I guess',
    'odds on the match',
    'the oddson favourite won',
    '',
  ])('finds no query in %j', (text) => {
    expect(parseOddsAsk(text)).toBeNull();
  });

  it.each(['What are the odds on', 'odds for the...', 'so, odds on the next'])(
    'waits for the subject after %j',
    (text) => {
      expect(parseOddsAsk(text)).toEqual({ kind: 'pending' });
    },
  );
});

describe('subjectFrom', () => {
  it.each([
    ['Paris Saint-Germain.', 'paris saint germain'],
    ['the PSG match tonight', 'psg'],
    ['that one', null],
    ['', null],
  ])('cleans the continuation %j into %j', (text, subject) => {
    expect(subjectFrom(text)).toBe(subject);
  });
});
