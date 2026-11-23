import { describe, expect, it } from 'vitest';
import { checkApiBaseUrl, checkBuildEnv, findSecrets, secretValues } from './package-checks.ts';

const manifest = {
  permissions: [{ name: 'network', whitelist: ['https://heads-up.example.workers.dev'] }],
};

describe('checkApiBaseUrl', () => {
  it('accepts a whitelisted https origin', () => {
    expect(checkApiBaseUrl('https://heads-up.example.workers.dev', manifest)).toEqual([]);
  });

  it('rejects a missing value', () => {
    expect(checkApiBaseUrl(undefined, manifest)).toEqual(['VITE_API_BASE_URL is not set']);
  });

  it('rejects a local development URL', () => {
    expect(checkApiBaseUrl('http://localhost:8787', manifest)).toEqual([
      'VITE_API_BASE_URL must use https: http://localhost:8787',
      'VITE_API_BASE_URL points to this machine: http://localhost:8787',
      'app.json network whitelist does not include http://localhost:8787',
    ]);
  });

  it('rejects an origin missing from the whitelist', () => {
    expect(checkApiBaseUrl('https://other.example.com', manifest)).toEqual([
      'app.json network whitelist does not include https://other.example.com',
    ]);
  });
});

describe('findSecrets', () => {
  it('flags an Anthropic key', () => {
    expect(findSecrets('index.js', 'const k="sk-ant-api03-abcdefghijklmnopqrstuv"')).toEqual([
      'index.js contains what looks like an Anthropic API key',
    ]);
  });

  it('accepts a bundle without secrets', () => {
    expect(findSecrets('index.js', 'fetch("https://heads-up.example.workers.dev/quote")')).toEqual(
      [],
    );
  });
});

describe('checkBuildEnv', () => {
  it('accepts an explicit app key and Deepgram mode', () => {
    expect(checkBuildEnv({ VITE_APP_KEY: 'a-real-key', VITE_STT_MODE: 'deepgram' })).toEqual([]);
  });

  it('rejects development defaults', () => {
    expect(checkBuildEnv({ VITE_APP_KEY: 'dev-key', VITE_STT_MODE: 'scripted' })).toHaveLength(2);
  });
});

describe('secret values', () => {
  it('collects secret-looking variables but not the shipped app key', () => {
    expect(
      secretValues({
        VITE_APP_KEY: 'shipped-key',
        DEEPGRAM_API_KEY: 'dg-secret-123',
        PATH: '/bin',
      }),
    ).toEqual(['dg-secret-123']);
  });

  it('flags a bundle that contains a secret value under any name', () => {
    expect(findSecrets('index.js', 'const x="dg-secret-123"', ['dg-secret-123'])).toEqual([
      'index.js contains the value of a secret environment variable',
    ]);
  });
});

describe('credentials in the API URL', () => {
  it('rejects user info', () => {
    expect(checkApiBaseUrl('https://u:p@heads-up.example.workers.dev', manifest)).toContain(
      'VITE_API_BASE_URL must not contain credentials',
    );
  });
});
