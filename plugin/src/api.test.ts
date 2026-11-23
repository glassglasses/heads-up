import { describe, expect, it, vi } from 'vitest';
import { createApi } from './api.ts';

function apiWith(response: Response) {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
  return { api: createApi({ baseUrl: 'https://w.example', appKey: 'k', fetch: fetcher }), fetcher };
}

describe('createApi', () => {
  it('sends the app key and reads a quote', async () => {
    const { api, fetcher } = apiWith(Response.json({ price: 1.5, changePercent: -2 }));
    await expect(api.getQuote('SOLUSDT')).resolves.toEqual({ price: 1.5, changePercent: -2 });
    expect(fetcher.mock.calls[0]?.[0]).toBe('https://w.example/quote/SOLUSDT');
    expect(fetcher.mock.calls[0]?.[1]?.headers).toEqual({ 'x-app-key': 'k' });
  });

  it('reads an STT token', async () => {
    const { api } = apiWith(Response.json({ token: 'jwt', expiresIn: 30 }));
    await expect(api.getSttToken()).resolves.toBe('jwt');
  });

  it('rejects on an error status', async () => {
    const { api } = apiWith(Response.json({ error: 'x' }, { status: 502 }));
    await expect(api.getQuote('SOLUSDT')).rejects.toThrow('502');
  });

  it('rejects a malformed quote', async () => {
    const { api } = apiWith(Response.json({ price: 'abc' }));
    await expect(api.getQuote('SOLUSDT')).rejects.toThrow('invalid quote');
  });
});
