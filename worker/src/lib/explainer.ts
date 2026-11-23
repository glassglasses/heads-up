import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import type { Headline, NewsAsset } from './news';

export const EXPLAINER_MODEL = 'claude-haiku-5-5';
export const MAX_REASON_CHARS = 60;
const MAX_TOKENS = 1_024;

const Explanation = z.object({
  reason: z.string(),
  headline_index: z.number().int().nullable(),
});

export interface ExplainInput {
  asset: NewsAsset;
  changePercent: number;
  headlines: Headline[];
  now: number;
}

export interface Explanation {
  reason: string;
  headline: Headline;
}

export type Explain = (input: ExplainInput) => Promise<Explanation | null>;

const SYSTEM = `You explain in one short line why a market asset moved, for a heads-up display on smart glasses.
Use only the numbered headlines you are given. Never state or estimate a price.
If no headline plausibly explains the move, set headline_index to null.
Otherwise set headline_index to the number of the headline you relied on and write reason as a plain phrase of at most ${MAX_REASON_CHARS} characters, no ticker, no trailing period.`;

function hoursAgo(now: number, at: number): string {
  return `${Math.max(0, Math.round((now - at) / 3_600_000))}h ago`;
}

export function buildPrompt(input: ExplainInput): string {
  const direction = input.changePercent >= 0 ? 'up' : 'down';
  const lines = input.headlines.map(
    (h, i) => `${i}. [${hoursAgo(input.now, h.publishedAt)}, ${h.source}] ${h.title}`,
  );
  return [
    `${input.asset.name} (${input.asset.symbol}) is ${direction} ${Math.abs(input.changePercent).toFixed(1)}% over 24 hours.`,
    'Headlines:',
    ...lines,
  ].join('\n');
}

export function createClaudeExplainer(client: Anthropic): Explain {
  return async (input) => {
    if (input.headlines.length === 0) return null;
    const response = await client.messages.parse({
      model: EXPLAINER_MODEL,
      max_tokens: MAX_TOKENS,
      system: SYSTEM,
      messages: [{ role: 'user', content: buildPrompt(input) }],
      output_config: { effort: 'low', format: zodOutputFormat(Explanation) },
    });
    if (response.stop_reason !== 'end_turn' || !response.parsed_output) return null;
    const { reason, headline_index: index } = response.parsed_output;
    const headline = index === null ? undefined : input.headlines[index];
    const text = reason.trim().replace(/\.$/, '');
    if (!headline || !text) return null;
    return { reason: text.slice(0, MAX_REASON_CHARS), headline };
  };
}
