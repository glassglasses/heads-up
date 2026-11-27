import { describe, expect, it } from 'vitest';
import { needsListeningNotice, readConfig, storedOrderUsd } from './config.ts';

describe('needsListeningNotice', () => {
  it.each([
    ['deepgram', '', true],
    ['deepgram', 'yes', true],
    ['deepgram', '1', false],
    ['scripted', '', false],
  ] as const)('with %s speech-to-text and stored answer "%s": %s', (mode, stored, expected) => {
    expect(needsListeningNotice(mode, stored)).toBe(expected);
  });
});

describe('readConfig', () => {
  it('defaults to scripted speech-to-text', () => {
    expect(readConfig({}).sttMode).toBe('scripted');
  });

  it('reads deepgram mode, base URL without trailing slash and app key', () => {
    expect(
      readConfig({
        VITE_STT_MODE: 'deepgram',
        VITE_API_BASE_URL: 'https://w.example/',
        VITE_APP_KEY: 'k',
      }),
    ).toMatchObject({ sttMode: 'deepgram', apiBaseUrl: 'https://w.example', appKey: 'k' });
  });

  it.each([
    [undefined, 50],
    ['25', 25],
    ['1000', 50],
    ['75', 50],
    ['abc', 50],
  ])('reads order amount %s as %s', (raw, expected) => {
    expect(readConfig({ VITE_ORDER_USD: raw }).orderUsd).toBe(expected);
  });

  it.each([
    ['100', 100],
    ['', 50],
    ['75', 50],
  ])('reads stored amount %s as %s', (raw, expected) => {
    expect(storedOrderUsd(raw, 50)).toBe(expected);
  });
});
