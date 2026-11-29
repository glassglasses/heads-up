import { EXPLORER_HASH, type OrderFill } from './api.ts';
import { formatChange, formatPrice, type QuoteView } from './cards/format.ts';
import { sparkline } from './chart/sparkline.ts';
import { storedVenue, type Venue } from './config.ts';

export type ListeningMode = 'continuous' | 'on-demand';

export type Status = 'connecting' | 'listening' | 'paused' | 'error';

export interface PhoneCard {
  id: string;
  symbol: string;
  name: string;
  pair: string;
}

export interface PhoneScreen {
  setStatus(kind: Status, text: string): void;
  setTranscript(finalText: string, interimText: string): void;
  onSay(handler: (text: string) => void): void;
  setMode(mode: ListeningMode): void;
  onModeChange(handler: (mode: ListeningMode) => void): void;
  setOrderUsd(usd: number): void;
  onOrderUsdChange(handler: (usd: number) => void): void;
  setVenue(venue: Venue): void;
  onVenueChange(handler: (venue: Venue) => void): void;
  setHistory(cards: readonly PhoneCard[]): void;
  /** Fills a recent card's tile with its price, 24h change and chart; `null` when it failed. */
  setQuote(cardId: string, quote: QuoteView | null): void;
  showOrderReceipt(fill: OrderFill, venue: Venue, symbol: string): void;
  onShare(handler: (card: PhoneCard) => Promise<void>): void;
  /** Arms (`true`) or cancels a +/-3% price alert for the card's asset. */
  onAlert(handler: (card: PhoneCard, arm: boolean) => Promise<void>): void;
  /** Pairs that have an alert running. */
  setAlerts(pairs: readonly string[]): void;
  /** Shows the listening notice and resolves once the wearer allows listening. */
  confirmListening(): Promise<void>;
}

export interface PhoneOptions {
  scripted: boolean;
  orderAmounts: readonly number[];
}

const STYLES = `
  :root {
    color-scheme: dark;
    --bg: #0d1110;
    --surface: #161b1a;
    --surface-2: #1d2423;
    --border: #2a3331;
    --text: #e9eeec;
    --muted: #9ba6a3;
    --accent: #3cfa44;
    --up: #4be08a;
    --down: #ff7a7a;
    --danger: #ff6b5e;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; background: var(--bg); color: var(--text);
    font: 16px/1.45 -apple-system, BlinkMacSystemFont, 'Helvetica Neue', system-ui, sans-serif; }
  .panel { display: flex; flex-direction: column; gap: 20px; max-width: 640px; margin: 0 auto;
    padding: 20px 16px 32px; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .brand { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
  h1 { font-size: 20px; font-weight: 700; margin: 0; letter-spacing: -0.01em; }
  .badge { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em;
    color: var(--accent); border: 1px solid currentColor; border-radius: 4px; padding: 1px 6px; }
  .status { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 500;
    padding: 5px 12px; border-radius: 999px; background: var(--surface); border: 1px solid var(--border);
    color: var(--muted); max-width: 70%; overflow-wrap: anywhere; }
  .status::before { content: ''; flex: none; width: 8px; height: 8px; border-radius: 50%;
    background: currentColor; }
  .status-listening { color: var(--accent); border-color: rgba(60, 250, 68, 0.4); }
  .status-listening::before { animation: pulse 1.6s ease-in-out infinite; }
  .status-error { color: var(--danger); border-color: rgba(255, 107, 94, 0.45); }
  @keyframes pulse { 50% { opacity: 0.3; } }
  @media (prefers-reduced-motion: reduce) { .status-listening::before { animation: none; } }
  h2 { font-size: 13px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em;
    color: var(--muted); margin: 0 0 8px; }
  .box { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 16px; }
  .notice { display: grid; gap: 10px; border-color: var(--accent); }
  .notice[hidden] { display: none; }
  .notice h2, .notice p { margin: 0; }
  .receipt-trigger { align-self: flex-start; min-height: 44px; }
  .receipt { width: min(440px, calc(100% - 32px)); max-height: calc(100% - 32px); margin: auto;
    background: var(--surface); color: var(--text); border: 1px solid var(--border);
    border-radius: 14px; padding: 20px; }
  .receipt::backdrop { background: rgba(5, 9, 8, 0.75); }
  .receipt h2 { font-size: 20px; letter-spacing: normal; text-transform: none; color: var(--text); }
  .receipt-result { margin: 0 0 14px; color: var(--accent); font-weight: 600; }
  .receipt dl { margin: 0 0 16px; display: grid; grid-template-columns: auto minmax(0, 1fr);
    gap: 8px 16px; font-variant-numeric: tabular-nums; }
  .receipt dt { color: var(--muted); }
  .receipt dd { margin: 0; overflow-wrap: anywhere; }
  .receipt-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .receipt-actions button, .receipt-actions a { min-height: 44px; }
  .receipt-actions a { display: inline-flex; align-items: center; color: var(--accent);
    padding: 8px 12px; border: 1px solid var(--border); border-radius: 10px; }
  .transcript { min-height: 88px; white-space: pre-wrap; word-break: break-word; }
  .interim { color: var(--muted); }
  form { display: flex; gap: 8px; }
  form[hidden] { display: none; }
  input, select { font: inherit; color: var(--text); background: var(--surface-2);
    border: 1px solid var(--border); border-radius: 10px; }
  input { flex: 1; min-width: 0; padding: 10px 12px; }
  select { padding: 8px 10px; max-width: 100%; }
  button { font: inherit; font-weight: 600; padding: 10px 16px; border-radius: 10px; border: 0;
    background: var(--accent); color: #04140a; cursor: pointer; }
  button:disabled { opacity: 0.5; cursor: default; }
  :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .muted { color: var(--muted); font-size: 13px; margin: 0; }
  .tiles { display: grid; gap: 10px; margin: 0; padding: 0; list-style: none; }
  .tile { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; align-items: center; }
  .tile-quote { display: contents; }
  .tile-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .symbol { font-weight: 700; margin-right: 6px; }
  .name { color: var(--muted); font-size: 14px; }
  .quote { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 8px; min-width: 0;
    font-variant-numeric: tabular-nums; }
  .price { font-size: 18px; font-weight: 600; }
  .unit { color: var(--muted); font-size: 12px; }
  .change { font-size: 14px; font-weight: 600; white-space: nowrap; }
  .up { color: var(--up); }
  .down { color: var(--down); }
  .flat { color: var(--muted); }
  .spark { grid-row: 1 / span 2; grid-column: 2; width: 112px; height: 40px; }
  .spark polyline { fill: none; stroke: currentColor; stroke-width: 2; stroke-linejoin: round;
    stroke-linecap: round; }
  .spark line { stroke: var(--muted); stroke-opacity: 0.6; stroke-width: 1; stroke-dasharray: 3 3; }
  .tile-actions { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .tile button[aria-pressed="true"] { border-color: var(--accent); color: var(--accent); }
  .tile button { padding: 7px 14px; min-height: 44px;
    font-size: 14px; background: var(--surface-2); color: var(--text); border: 1px solid var(--border); }
  .settings { display: grid; gap: 12px; }
  .setting { display: flex; align-items: center; justify-content: space-between; gap: 12px;
    flex-wrap: wrap; font-size: 15px; }
  .gestures { margin: 0; padding: 0; list-style: none; display: grid; gap: 4px; }
  .gestures b { color: var(--text); font-weight: 600; }
  footer { border-top: 1px solid var(--border); padding-top: 12px; }
`;

const TRANSCRIPT_TAIL_CHARS = 400;
const HISTORY_ON_PHONE = 5;
const SVG_NS = 'http://www.w3.org/2000/svg';
const SPARK_BOX = { width: 112, height: 40, padding: 3 };

export type Direction = 'up' | 'down' | 'flat';

export function directionOf(changePercent: number): Direction {
  const shown = formatChange(changePercent);
  if (shown === null || Number(shown.replace('%', '')) === 0) return 'flat';
  return changePercent > 0 ? 'up' : 'down';
}

/** SVG polyline points for the tile chart, or null when the series cannot be drawn. */
export function sparkPoints(
  values: readonly number[],
): { points: string; baselineY: number } | null {
  const geometry = sparkline(values, SPARK_BOX);
  if (!geometry) return null;
  const points = geometry.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  return { points, baselineY: Number(geometry.baselineY.toFixed(1)) };
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  children: Node[] = [],
): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
}

const RECEIPT_NUMBER = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 12 });
const HYPERLIQUID_EXPLORER = 'https://app.hyperliquid-testnet.xyz/explorer/tx/';

function mountOrderReceipt() {
  const trigger = el('button', {
    className: 'receipt-trigger',
    type: 'button',
    textContent: 'View last order receipt',
    hidden: true,
  });
  const result = el('p', { className: 'receipt-result' });
  const rows = el('dl');
  const close = el('button', { type: 'button', textContent: 'Close' });
  close.setAttribute('autofocus', '');
  const actions = el('div', { className: 'receipt-actions' }, [close]);
  const dialog = el('dialog', { className: 'receipt' }, [
    el('h2', { id: 'order-receipt-title', textContent: 'Order receipt' }),
    result,
    rows,
    actions,
  ]);
  dialog.setAttribute('aria-labelledby', 'order-receipt-title');

  const open = () => {
    if (!dialog.open) dialog.showModal();
  };
  trigger.addEventListener('click', open);
  close.addEventListener('click', () => dialog.close());

  return {
    dialog,
    trigger,
    show(fill: OrderFill, venue: Venue, symbol: string) {
      const binance = venue === 'binance';
      const currency = binance ? 'USDT' : 'USDC';
      const receipt = fill.receipt;
      result.textContent = fill.partial ? 'Partially filled' : 'Filled';
      const entries: [string, string][] = [
        ['Venue', binance ? 'Binance Spot Testnet' : 'Hyperliquid Testnet'],
        ['Market', binance ? fill.pair : `${symbol} perp`],
        ['Quantity', `${RECEIPT_NUMBER.format(fill.qty)} ${symbol}`],
        ['Average price', `${RECEIPT_NUMBER.format(fill.avgPrice)} ${currency}`],
        [binance ? 'Spent' : 'Notional', `${RECEIPT_NUMBER.format(fill.quoteSpent)} ${currency}`],
      ];
      if (receipt) entries.push(['Order ID', receipt.orderId]);
      if (receipt?.executedAt !== undefined) {
        entries.push(['Executed at', new Date(receipt.executedAt).toISOString()]);
      }
      if (binance && receipt?.tradeIds?.length) {
        entries.push(['Trade IDs', receipt.tradeIds.join(', ')]);
      }
      rows.replaceChildren(
        ...entries.flatMap(([label, value]) => [
          el('dt', { textContent: label }),
          el('dd', { textContent: value }),
        ]),
      );
      const hashes = binance
        ? []
        : (receipt?.transactionHashes ?? []).filter((hash) => EXPLORER_HASH.test(hash));
      const links = hashes.map((hash, index) =>
        el('a', {
          href: HYPERLIQUID_EXPLORER + hash,
          target: '_blank',
          rel: 'noopener noreferrer',
          textContent:
            hashes.length === 1 ? 'View on Explorer' : `View fill ${index + 1} on Explorer`,
        }),
      );
      actions.replaceChildren(close, ...links);
      trigger.hidden = false;
      open();
      close.focus();
    },
  };
}

function svg(tag: string, attrs: Record<string, string>): SVGElement {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  return element as SVGElement;
}

function sparkChart(values: readonly number[], direction: Direction): SVGElement | null {
  const geometry = sparkPoints(values);
  if (!geometry) return null;
  const chart = svg('svg', {
    class: `spark ${direction}`,
    viewBox: `0 0 ${String(SPARK_BOX.width)} ${String(SPARK_BOX.height)}`,
    role: 'img',
    'aria-label': '24 hour price chart',
  });
  const y = String(geometry.baselineY);
  chart.append(
    svg('line', { x1: '0', x2: String(SPARK_BOX.width), y1: y, y2: y }),
    svg('polyline', { points: geometry.points }),
  );
  return chart;
}

function quoteLine(quote: QuoteView | null | undefined): HTMLElement {
  if (quote === undefined) {
    return el('div', { className: 'quote muted', textContent: 'Loading price...' });
  }
  const price = quote === null ? null : formatPrice(quote.price);
  if (quote === null || price === null) {
    return el('div', { className: 'quote muted', textContent: 'Price unavailable' });
  }
  const change = formatChange(quote.changePercent);
  const children: Node[] = [
    el('span', { className: 'price', textContent: price }),
    el('span', { className: 'unit', textContent: 'USDT' }),
  ];
  if (change !== null) {
    children.push(
      el('span', {
        className: `change ${directionOf(quote.changePercent)}`,
        textContent: `${change} 24h`,
      }),
    );
  }
  return el('div', { className: 'quote' }, children);
}

function section(title: string, children: Node[]): HTMLElement {
  return el('section', {}, [el('h2', { textContent: title }), ...children]);
}

export function mountPhoneScreen(root: HTMLElement, options: PhoneOptions): PhoneScreen {
  const style = el('style', { textContent: STYLES });
  document.head.appendChild(style);

  const status = el('div', { className: 'status', textContent: 'Connecting' });
  status.setAttribute('role', 'status');
  const finalEl = el('span');
  const interimEl = el('span', { className: 'interim' });
  const input = el('input', {
    placeholder: 'Type what was said, e.g. solana is ripping',
    autocomplete: 'off',
  });
  input.setAttribute('aria-label', 'What was said');
  const modeSelect = el('select', { id: 'mode' }, [
    el('option', { value: 'continuous', textContent: 'Continuously' }),
    el('option', { value: 'on-demand', textContent: 'On demand (long press, 10 s)' }),
  ]);
  const venueSelect = el('select', { id: 'venue' }, [
    el('option', { value: 'binance', textContent: 'Binance spot testnet' }),
    el('option', { value: 'hyperliquid', textContent: 'Hyperliquid perps testnet' }),
  ]);
  const amountSelect = el(
    'select',
    { id: 'amount' },
    options.orderAmounts.map((usd) =>
      el('option', { value: String(usd), textContent: '$' + String(usd) }),
    ),
  );
  const form = el('form', { hidden: !options.scripted }, [
    input,
    el('button', { type: 'submit', textContent: 'Say' }),
  ]);
  const historyList = el('ul', { className: 'tiles' });
  const emptyHistory = el('p', {
    className: 'box muted',
    textContent: 'Mention an asset in a conversation and its card shows up here.',
  });
  const shareStatus = el('p', { className: 'muted' });
  shareStatus.setAttribute('aria-live', 'polite');
  const transcript = el('div', { className: 'box transcript' }, [finalEl, interimEl]);
  transcript.setAttribute('aria-live', 'polite');
  const allowListening = el('button', { type: 'button', textContent: 'Allow listening' });
  const notice = el('section', { className: 'box notice', hidden: true }, [
    el('h2', { textContent: 'Before Heads Up listens' }),
    el('p', {
      textContent:
        'Heads Up streams what the glasses microphone hears to Deepgram, a speech-to-text ' +
        'service, to recognize asset names. That includes the people you are talking with: ' +
        'tell them before you start.',
    }),
    el('p', {
      textContent:
        'Heads Up stores no audio and no transcript. Its backend only receives the assets it ' +
        'detects and the few words you say after "odds on", which it looks up on Polymarket. ' +
        'Deepgram keeps the audio only for as long as it takes to process it.',
    }),
    el('p', {
      textContent:
        'The glasses show mic on or mic off. A long press stops listening, and On demand in ' +
        'Settings listens for 10 s only when you ask.',
    }),
    allowListening,
  ]);
  const setting = (label: string, control: HTMLSelectElement) =>
    el('div', { className: 'setting' }, [
      el('label', { htmlFor: control.id, textContent: label }),
      control,
    ]);
  const gesture = (name: string, action: string) =>
    el('li', { className: 'muted' }, [
      el('b', { textContent: name }),
      document.createTextNode(' ' + action),
    ]);

  const receipt = mountOrderReceipt();
  root.replaceChildren(
    el('main', { className: 'panel' }, [
      el('header', {}, [
        el('div', { className: 'brand' }, [
          el('h1', { textContent: 'Heads Up' }),
          el('span', { className: 'badge', textContent: 'Testnet' }),
        ]),
        status,
      ]),
      notice,
      receipt.trigger,
      section('Transcript', [transcript]),
      form,
      section('Recent cards', [historyList, emptyHistory, shareStatus]),
      section('Settings', [
        el('div', { className: 'box settings' }, [
          setting('Listening', modeSelect),
          setting('Testnet order amount', amountSelect),
          setting('Order venue', venueSelect),
        ]),
      ]),
      section('On the glasses', [
        el('ul', { className: 'gestures' }, [
          gesture('Long press', 'listen on or off'),
          gesture('Tap', 'buy on testnet, then tap again to confirm'),
          gesture('Swipe', 'browse card history, or cancel an order'),
          gesture('Double tap', 'exit'),
          gesture('Say "odds on PSG"', 'Polymarket odds for the next match'),
        ]),
      ]),
      el('footer', {}, [
        el('p', {
          className: 'muted',
          textContent: 'Testnet only. Not financial advice. Audio is never stored.',
        }),
      ]),
    ]),
    receipt.dialog,
  );

  let sayHandler: ((text: string) => void) | null = null;
  let modeHandler: ((mode: ListeningMode) => void) | null = null;
  let amountHandler: ((usd: number) => void) | null = null;
  let venueHandler: ((venue: Venue) => void) | null = null;
  let shareHandler: ((card: PhoneCard) => Promise<void>) | null = null;
  let alertHandler: ((card: PhoneCard, arm: boolean) => Promise<void>) | null = null;
  const sharing = new Set<string>();
  let alerted = new Set<string>();
  const alertButtons = new Map<string, { pair: string; button: HTMLButtonElement }>();
  const paintAlert = (button: HTMLButtonElement, on: boolean) => {
    button.textContent = on ? 'Alert set, cancel' : 'Alert +/-3%';
    button.setAttribute('aria-pressed', String(on));
  };
  // One tile per card, kept across updates so a tap in progress and keyboard focus survive.
  const tiles = new Map<string, { li: HTMLLIElement; quoteSlot: HTMLElement }>();
  let shown: readonly PhoneCard[] = [];

  const shareButton = (card: PhoneCard) => {
    const button = el('button', {
      type: 'button',
      textContent: 'Share to Telegram',
      disabled: sharing.has(card.id),
    });
    button.addEventListener('click', () => {
      if (!shareHandler || sharing.has(card.id)) return;
      sharing.add(card.id);
      button.disabled = true;
      shareStatus.textContent = 'Sharing ' + card.symbol + '...';
      shareHandler(card)
        .then(() => (shareStatus.textContent = card.symbol + ' shared to Telegram'))
        .catch((err: unknown) => {
          shareStatus.textContent = err instanceof Error ? err.message : String(err);
        })
        .finally(() => {
          sharing.delete(card.id);
          button.disabled = false;
        });
    });
    return button;
  };

  const alertButton = (card: PhoneCard) => {
    const button = el('button', { type: 'button' });
    paintAlert(button, alerted.has(card.pair));
    button.addEventListener('click', () => {
      if (!alertHandler || button.disabled) return;
      const arm = !alerted.has(card.pair);
      button.disabled = true;
      alertHandler(card, arm)
        .then(() => {
          shareStatus.textContent = arm
            ? card.symbol + ': alert at +/-3% while the app runs'
            : card.symbol + ' alert cancelled';
        })
        .catch((err: unknown) => {
          shareStatus.textContent = err instanceof Error ? err.message : String(err);
        })
        .finally(() => (button.disabled = false));
    });
    alertButtons.set(card.id, { pair: card.pair, button });
    return button;
  };

  const tileFor = (card: PhoneCard) => {
    const existing = tiles.get(card.id);
    if (existing) return existing.li;
    const quoteSlot = el('div', { className: 'tile-quote' }, [quoteLine(undefined)]);
    const li = el('li', { className: 'box tile' }, [
      el('div', { className: 'tile-name' }, [
        el('span', { className: 'symbol', textContent: card.symbol }),
        el('span', { className: 'name', textContent: card.name }),
      ]),
      quoteSlot,
      el('div', { className: 'tile-actions' }, [shareButton(card), alertButton(card)]),
    ]);
    tiles.set(card.id, { li, quoteSlot });
    return li;
  };

  const renderHistory = () => {
    const wanted = shown.map(tileFor);
    const keep = new Set<Element>(wanted);
    for (const li of Array.from(historyList.children)) if (!keep.has(li)) li.remove();
    // Moving a node drops its focus, so tiles already in place are never re-inserted.
    let cursor = historyList.firstElementChild;
    for (const li of wanted) {
      if (li === cursor) cursor = cursor.nextElementSibling;
      else historyList.insertBefore(li, cursor);
    }
    emptyHistory.hidden = shown.length > 0;
  };

  venueSelect.addEventListener('change', () => {
    venueHandler?.(storedVenue(venueSelect.value));
  });
  amountSelect.addEventListener('change', () => {
    amountHandler?.(Number(amountSelect.value));
  });
  modeSelect.addEventListener('change', () => {
    const mode = modeSelect.value === 'on-demand' ? 'on-demand' : 'continuous';
    modeHandler?.(mode);
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    sayHandler?.(input.value);
    input.value = '';
  });

  return {
    setStatus(kind, text) {
      status.className = `status status-${kind}`;
      status.textContent = text;
      status.title = text;
    },
    setTranscript(finalText, interimText) {
      finalEl.textContent = finalText.slice(-TRANSCRIPT_TAIL_CHARS);
      interimEl.textContent = interimText ? ` ${interimText}` : '';
    },
    onSay(handler) {
      sayHandler = handler;
    },
    setMode(mode) {
      modeSelect.value = mode;
    },
    onModeChange(handler) {
      modeHandler = handler;
    },
    setOrderUsd(usd) {
      amountSelect.value = String(usd);
    },
    setVenue(venue) {
      venueSelect.value = venue;
    },
    onVenueChange(handler) {
      venueHandler = handler;
    },
    onOrderUsdChange(handler) {
      amountHandler = handler;
    },
    setHistory(cards) {
      shown = cards.slice(0, HISTORY_ON_PHONE);
      const kept = new Set(shown.map((card) => card.id));
      for (const id of tiles.keys()) if (!kept.has(id)) tiles.delete(id);
      for (const id of alertButtons.keys()) if (!kept.has(id)) alertButtons.delete(id);
      renderHistory();
    },
    setQuote(cardId, quote) {
      const tile = tiles.get(cardId);
      if (!tile) return;
      const chart = quote?.spark ? sparkChart(quote.spark, directionOf(quote.changePercent)) : null;
      tile.quoteSlot.replaceChildren(...(chart ? [chart] : []), quoteLine(quote));
    },
    showOrderReceipt: receipt.show,
    onShare(handler) {
      shareHandler = handler;
    },
    onAlert(handler) {
      alertHandler = handler;
    },
    setAlerts(pairs) {
      alerted = new Set(pairs);
      for (const { pair, button } of alertButtons.values()) paintAlert(button, alerted.has(pair));
    },
    confirmListening() {
      notice.hidden = false;
      return new Promise((resolve) => {
        allowListening.addEventListener(
          'click',
          () => {
            notice.hidden = true;
            resolve();
          },
          { once: true },
        );
      });
    },
  };
}
