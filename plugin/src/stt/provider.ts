export interface TranscriptSegment {
  text: string;
  isFinal: boolean;
  /** When the last audio covered by this segment was sent, on the provider's clock. */
  audioEndAt?: number;
}

export interface SttHandlers {
  onSegment(segment: TranscriptSegment): void;
  onError(error: Error): void;
}

export interface SttProvider {
  start(handlers: SttHandlers): Promise<void>;
  sendPcm(chunk: Uint8Array): void;
  stop(): void;
}

export interface SocketLike {
  readonly readyState: number;
  readonly bufferedAmount: number;
  binaryType: string;
  onopen: ((event: Event) => unknown) | null;
  onmessage: ((event: MessageEvent) => unknown) | null;
  onclose: ((event: CloseEvent) => unknown) | null;
  onerror: ((event: Event) => unknown) | null;
  send(data: string | Uint8Array<ArrayBuffer>): void;
  close(code?: number, reason?: string): void;
}

export type SocketFactory = (url: string, protocols: string[]) => SocketLike;

export const SOCKET_CONNECTING = 0;
export const SOCKET_OPEN = 1;
