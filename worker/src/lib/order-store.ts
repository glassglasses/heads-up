import type { OrderReceipt } from './order-receipt';

export interface Fill {
  pair: string;
  qty: number;
  avgPrice: number;
  quoteSpent: number;
  partial: boolean;
  receipt?: OrderReceipt;
}

export type OrderRecord =
  | { state: 'pending'; sentAt: number; pair: string }
  | { state: 'filled'; fill: Fill }
  | { state: 'failed'; reason: string };

export interface OrderStore {
  get(clientOrderId: string): Promise<OrderRecord | undefined>;
  put(clientOrderId: string, record: OrderRecord): Promise<void>;
}

const MAX_RECORDS = 1_000;

export function createMemoryOrderStore(): OrderStore {
  const records = new Map<string, OrderRecord>();
  return {
    get: (id) => Promise.resolve(records.get(id)),
    put(id, record) {
      records.delete(id);
      if (records.size >= MAX_RECORDS) {
        const oldest = records.keys().next().value;
        if (oldest !== undefined) records.delete(oldest);
      }
      records.set(id, record);
      return Promise.resolve();
    },
  };
}
