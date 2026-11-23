export type SttMode = 'deepgram' | 'scripted';

export interface AppConfig {
  apiBaseUrl: string;
  appKey: string;
  sttMode: SttMode;
}

export function readConfig(env: Record<string, string | undefined>): AppConfig {
  return {
    apiBaseUrl: (env.VITE_API_BASE_URL ?? '').replace(/\/+$/, ''),
    appKey: env.VITE_APP_KEY ?? '',
    sttMode: env.VITE_STT_MODE === 'deepgram' ? 'deepgram' : 'scripted',
  };
}
