const CURRENCY = /[$€£¥₿]|\b(usd|usdt|dollars?|euros?)\b/i;
const NUMBER = /\d+(?:[.,]\d+)*/g;

const INVISIBLE_RANGES: readonly [number, number][] = [
  [0x0000, 0x001f],
  [0x007f, 0x009f],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2066, 0x2069],
  [0xfeff, 0xfeff],
];

function isInvisible(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return INVISIBLE_RANGES.some(([from, to]) => code >= from && code <= to);
}

export function cleanText(text: string, maxChars: number): string {
  const visible = Array.from(text, (char) => (isInvisible(char) ? ' ' : char)).join('');
  const flat = visible.split(/\s+/).filter(Boolean).join(' ');
  return Array.from(flat).slice(0, maxChars).join('').trim();
}

/** Numbers in a model reason must come from the headline it cites, and no currency is allowed. */
export function isGroundedReason(reason: string, headline: string): boolean {
  if (CURRENCY.test(reason)) return false;
  const allowed = new Set(headline.match(NUMBER) ?? []);
  return (reason.match(NUMBER) ?? []).every((n) => allowed.has(n));
}
