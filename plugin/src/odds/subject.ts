/**
 * What a final transcript segment asks: a subject, a trigger still waiting for its subject,
 * a trigger followed by nothing usable, or no trigger at all (`null`).
 */
export type OddsAsk =
  { kind: 'subject'; subject: string } | { kind: 'pending' } | { kind: 'rejected' } | null;

export const MAX_SUBJECT_WORDS = 4;
const MIN_SUBJECT_CHARS = 2;
// A longer continuation is a new sentence, not the end of the question.
const MAX_CONTINUATION_WORDS = 6;
// Greedy on purpose: the last "odds on" of the segment is the one being asked.
const TRIGGER = /^.*\bodds\s+(?:on|for)\b(.*)$/is;
// "U.S." and "P.S.G." are one word, not the end of a sentence.
const DOTTED_INITIALS = /\b(?:[a-z]\.){2,}/gi;
const SENTENCE_END = /[.?!;:,]/;
const SPOKEN = /[\p{L}\p{N}]/u;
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

function firstSentence(text: string): string {
  const undotted = text.replace(DOTTED_INITIALS, (initials) => initials.replaceAll('.', ''));
  return undotted.split(SENTENCE_END, 1)[0] ?? '';
}

// Speech-to-text may spell an abbreviation out: "p s g", "a s roma".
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

function wordsOf(sentence: string): string[] {
  const words = sentence
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  return joinSpelledLetters(words);
}

function leadIn(words: string[]): number {
  let start = 0;
  while (start < words.length && ARTICLES.has(words[start] ?? '')) start++;
  while (start < words.length && FILLERS.has(words[start] ?? '')) start++;
  return start;
}

function subjectOf(words: string[]): string | null {
  const named = words.slice(leadIn(words));
  if (PRONOUNS.has(named[0] ?? '')) return null;
  const end = named.findIndex((word) => TAIL.has(word));
  const kept = named.slice(0, end === -1 ? MAX_SUBJECT_WORDS : Math.min(end, MAX_SUBJECT_WORDS));
  const subject = kept.join(' ');
  return subject.length < MIN_SUBJECT_CHARS ? null : subject;
}

export function parseOddsAsk(text: string): OddsAsk {
  const rest = text.match(TRIGGER)?.[1];
  if (rest === undefined) return null;
  const sentence = firstSentence(rest);
  const words = wordsOf(sentence);
  // Words in a script the parser cannot read are not a pause.
  if (words.length === 0 && SPOKEN.test(sentence)) return { kind: 'rejected' };
  if (leadIn(words) === words.length) return { kind: 'pending' };
  const subject = subjectOf(words);
  return subject === null ? { kind: 'rejected' } : { kind: 'subject', subject };
}

/** The subject in the short segment that follows a trigger left pending. */
export function subjectFrom(text: string): string | null {
  const words = wordsOf(firstSentence(text));
  return words.length > MAX_CONTINUATION_WORDS ? null : subjectOf(words);
}
