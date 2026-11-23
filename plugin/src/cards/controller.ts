export interface CardAsset {
  symbol: string;
  pair: string;
  name: string;
  kind: 'crypto' | 'stock';
}

export interface Card extends CardAsset {
  id: string;
  shownAt: number;
}

export interface CardTimers {
  setTimeout(handler: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface CardControllerOptions {
  onChange(current: Card | null): void;
  now?: () => number;
  timers?: CardTimers;
  newId?: () => string;
}

export interface CardController {
  offer(asset: CardAsset): boolean;
  current(): Card | null;
  history(): readonly Card[];
  dismiss(): void;
  hold(): void;
  release(): void;
  dispose(): void;
}

export const CARD_VISIBLE_MS = 10_000;
export const ASSET_COOLDOWN_MS = 60_000;
export const MAX_QUEUE = 3;
export const MAX_HISTORY = 20;

const CARD_ID_BYTES = 8;

export function randomCardId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CARD_ID_BYTES));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

const defaultTimers: CardTimers = {
  setTimeout: (handler, ms) => globalThis.setTimeout(handler, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function createCardController(options: CardControllerOptions): CardController {
  const now = options.now ?? Date.now;
  const timers = options.timers ?? defaultTimers;
  const newId = options.newId ?? randomCardId;
  const lastShown = new Map<string, number>();
  const queue: CardAsset[] = [];
  let history: Card[] = [];
  let current: Card | null = null;
  let hideTimer: unknown = null;
  let held = false;

  const clearHideTimer = () => {
    if (hideTimer !== null) timers.clearTimeout(hideTimer);
    hideTimer = null;
  };

  const armHideTimer = () => {
    clearHideTimer();
    if (!held) hideTimer = timers.setTimeout(advance, CARD_VISIBLE_MS);
  };

  const show = (asset: CardAsset) => {
    const card: Card = { ...asset, id: newId(), shownAt: now() };
    current = card;
    lastShown.set(asset.symbol, card.shownAt);
    history = [card, ...history].slice(0, MAX_HISTORY);
    armHideTimer();
    options.onChange(card);
  };

  function advance() {
    clearHideTimer();
    const next = queue.shift();
    if (next) {
      show(next);
      return;
    }
    current = null;
    options.onChange(null);
  }

  const coolingDown = (symbol: string) => {
    const shownAt = lastShown.get(symbol);
    return shownAt !== undefined && now() - shownAt < ASSET_COOLDOWN_MS;
  };

  return {
    offer(asset) {
      if (current?.symbol === asset.symbol) return false;
      if (queue.some((q) => q.symbol === asset.symbol)) return false;
      if (coolingDown(asset.symbol)) return false;
      if (!current) {
        show(asset);
        return true;
      }
      if (queue.length >= MAX_QUEUE) return false;
      queue.push(asset);
      return true;
    },
    current: () => current,
    history: () => history,
    dismiss() {
      held = false;
      if (current) advance();
    },
    hold() {
      if (!current) return;
      held = true;
      clearHideTimer();
    },
    release() {
      if (!held) return;
      held = false;
      if (current) armHideTimer();
    },
    dispose() {
      clearHideTimer();
      queue.length = 0;
    },
  };
}
