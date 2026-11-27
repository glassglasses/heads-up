/** What a final transcript segment asks: a subject, a trigger still waiting for its subject, or nothing. */
export type OddsAsk = { kind: 'subject'; subject: string } | { kind: 'pending' } | null;

export const MAX_SUBJECT_WORDS = 4;
// Greedy on purpose: the last "odds on" of the segment is the one being asked.
const TRIGGER = /^.*\bodds\s+(?:on|for)\b(.*)$/is;
const SENTENCE_END = /[.?!;:,]/;
const ARTICLES = new Set(['the', 'a', 'an']);
const FILLERS = new Set(['next', 'upcoming', 'tonights', 'todays']);
const PRONOUNS = new Set([
  'it',
  'that',
  'this',
  'these',
  'those',
  'them',
  'him',
  'her',
  'us',
  'me',
  'you',
]);
const TAIL = new Set([
  'match',
  'game',
  'fixture',
  'tonight',
  'tomorrow',
  'today',
  'winning',
  'win',
  'wins',
  'to',
  'beating',
  'beat',
  'vs',
  'versus',
  'against',
  'at',
  'in',
  'on',
  'for',
  'before',
  'please',
  'right',
  'now',
  'this',
  'next',
]);

function wordsOf(text: string): string[] {
  const sentence = text.split(SENTENCE_END, 1)[0] ?? '';
  return sentence
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

// Speech-to-text may spell an abbreviation out: "p s g".
function joinSpelledLetters(words: string[]): string[] {
  const joined: string[] = [];
  let letters = '';
  const flush = () => {
    if (letters !== '') joined.push(letters);
    letters = '';
  };
  for (const word of words) {
    if (/^[a-z]$/.test(word)) {
      letters += word;
      continue;
    }
    flush();
    joined.push(word);
  }
  flush();
  return joined;
}

function leadIn(words: string[]): number {
  let start = 0;
  while (start < words.length && ARTICLES.has(words[start] ?? '')) start++;
  while (start < words.length && FILLERS.has(words[start] ?? '')) start++;
  return start;
}

function subjectOf(words: string[]): string | null {
  const named = joinSpelledLetters(words.slice(leadIn(words)));
  if (PRONOUNS.has(named[0] ?? '')) return null;
  const end = named.findIndex((word) => TAIL.has(word));
  const subject = named.slice(0, end === -1 ? MAX_SUBJECT_WORDS : Math.min(end, MAX_SUBJECT_WORDS));
  return subject.length === 0 ? null : subject.join(' ');
}

export function parseOddsAsk(text: string): OddsAsk {
  const rest = text.match(TRIGGER)?.[1];
  if (rest === undefined) return null;
  const words = wordsOf(rest);
  if (leadIn(words) === words.length) return { kind: 'pending' };
  const subject = subjectOf(words);
  return subject === null ? null : { kind: 'subject', subject };
}

/** The subject in the segment that follows a trigger left pending. */
export function subjectFrom(text: string): string | null {
  return subjectOf(wordsOf(text));
}
