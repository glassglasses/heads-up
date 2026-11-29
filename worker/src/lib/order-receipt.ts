export interface OrderReceipt {
  orderId: string;
  executedAt?: number;
  tradeIds?: string[];
  transactionHashes?: string[];
}

export const RECEIPT_LOOKUP_MS = 1_000;

export function receiptId(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  if (typeof value === 'string' && /^\d{1,24}$/.test(value)) return value;
}

export function executionTime(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 8.64e15) {
    return value;
  }
}
