import { describe, expect, it } from 'vitest';
import { readConfig } from './config.ts';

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
    ).toEqual({ sttMode: 'deepgram', apiBaseUrl: 'https://w.example', appKey: 'k' });
  });
});
