import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { EXPLAINER_MODEL, MAX_REASON_CHARS, buildPrompt, createClaudeExplainer } from './explainer';
import type { Headline } from './news';

const now = 1_800_000_000_000;
const headlines: Headline[] = [
  { title: 'Solana ETF inflows hit a record', source: 'Reuters', publishedAt: now - 3_600_000 },
  { title: 'Network upgrade ships', source: 'CoinDesk', publishedAt: now - 7_200_000 },
];
const input = {
  asset: { symbol: 'SOL', name: 'Solana', kind: 'crypto' as const },
  changePercent: 6.2,
  headlines,
  now,
};

function clientReplying(payload: unknown, stopReason = 'end_turn') {
  const requests: Record<string, unknown>[] = [];
  const fetcher: typeof fetch = async (_url, init) => {
    requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return Response.json({
      id: 'msg_test',
      type: 'message',
      role: 'assistant',
      model: EXPLAINER_MODEL,
      content: [{ type: 'text', text: JSON.stringify(payload) }],
      stop_reason: stopReason,
      stop_sequence: null,
      stop_details: null,
      usage: { input_tokens: 10, output_tokens: 10 },
    });
  };
  return { client: new Anthropic({ apiKey: 'test', fetch: fetcher, maxRetries: 0 }), requests };
}

describe('buildPrompt', () => {
  it('numbers dated headlines and states the move without a price', () => {
    expect(buildPrompt(input)).toBe(
      [
        'Solana (SOL) is up 6.2% over 24 hours.',
        'Headlines:',
        '0. [1h ago, Reuters] Solana ETF inflows hit a record',
        '1. [2h ago, CoinDesk] Network upgrade ships',
      ].join('\n'),
    );
  });
});

describe('createClaudeExplainer', () => {
  it('returns the reason and the headline it relied on', async () => {
    const { client } = clientReplying({ reason: 'Record ETF inflows.', headline_index: 0 });
    await expect(createClaudeExplainer(client)(input)).resolves.toEqual({
      reason: 'Record ETF inflows',
      headline: headlines[0],
    });
  });

  it('asks the configured model for structured output at low effort', async () => {
    const { client, requests } = clientReplying({ reason: 'x', headline_index: 0 });
    await createClaudeExplainer(client)(input);
    expect(requests[0]).toMatchObject({
      model: EXPLAINER_MODEL,
      output_config: { effort: 'low', format: { type: 'json_schema' } },
    });
  });

  it.each([
    [{ reason: 'Something else', headline_index: null }, 'no headline chosen'],
    [{ reason: 'Invented', headline_index: 7 }, 'an index outside the list'],
    [{ reason: '   ', headline_index: 0 }, 'an empty reason'],
  ])('returns nothing for %j (%s)', async (payload, _case) => {
    const { client } = clientReplying(payload);
    await expect(createClaudeExplainer(client)(input)).resolves.toBeNull();
  });

  it('returns nothing when the model refuses', async () => {
    const { client } = clientReplying({ reason: 'x', headline_index: 0 }, 'refusal');
    await expect(createClaudeExplainer(client)(input)).resolves.toBeNull();
  });

  it('caps the reason length', async () => {
    const { client } = clientReplying({ reason: 'r'.repeat(200), headline_index: 1 });
    const result = await createClaudeExplainer(client)(input);
    expect(result?.reason).toHaveLength(MAX_REASON_CHARS);
  });

  it('does not call the model without headlines', async () => {
    const { client, requests } = clientReplying({ reason: 'x', headline_index: 0 });
    await createClaudeExplainer(client)({ ...input, headlines: [] });
    expect(requests).toHaveLength(0);
  });
});
