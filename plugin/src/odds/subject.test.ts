import { describe, expect, it } from 'vitest';
import { parseOddsAsk, subjectFrom } from './subject.ts';

describe('parseOddsAsk', () => {
  it.each([
    ['What are the odds on PSG?', 'psg'],
    ['odds on the next PSG match', 'psg'],
    ['Odds on Paris Saint-Germain winning tonight.', 'paris saint germain'],
    ['what are the odds for the Lakers game tonight', 'lakers'],
    ['odds on P S G', 'psg'],
    ['odds on A S Roma', 'as roma'],
    ['odds on a c milan against Inter', 'ac milan'],
    ["odds on Arsenal's next game", 'arsenal'],
    ['Odds on Olympique de Marseille, please', 'olympique de marseille'],
    ['odds on Deportivo Alavés against Real Madrid', 'deportivo alaves'],
    ['I had odds on one thing, but what are the odds on Real Madrid', 'real madrid'],
    ['odds on the US election', 'us election'],
    ['What are the odds on a U.S. recession this year?', 'us recession'],
    [
      'odds on the government shutting down again before christmas',
      'government shutting down again',
    ],
  ])('reads %j as a query about %j', (text, subject) => {
    expect(parseOddsAsk(text)).toEqual({ kind: 'subject', subject });
  });

  it.each(['the odds of that are low', 'I like those odds', 'the oddson favourite won', ''])(
    'finds no query in %j',
    (text) => {
      expect(parseOddsAsk(text)).toBeNull();
    },
  );

  it.each([
    'what are the odds on that',
    'odds on it, I guess',
    'odds on the match',
    'odds on X',
    'odds on 東京',
  ])('rejects the query in %j', (text) => {
    expect(parseOddsAsk(text)).toEqual({ kind: 'rejected' });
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
    ['anyway I think we should go and get lunch now', null],
    ['', null],
  ])('cleans the continuation %j into %j', (text, subject) => {
    expect(subjectFrom(text)).toBe(subject);
  });
});
