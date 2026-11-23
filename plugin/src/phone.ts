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
  setHistory(cards: readonly PhoneCard[]): void;
  onShare(handler: (card: PhoneCard) => Promise<void>): void;
}

export interface PhoneOptions {
  scripted: boolean;
  orderAmounts: readonly number[];
}

const STYLES = `
  :root { color-scheme: dark; }
  html, body { margin: 0; height: 100%; background: #232323; color: #e5e5e5;
    font: 16px/1.4 -apple-system, BlinkMacSystemFont, 'Helvetica Neue', system-ui, sans-serif; }
  .panel { display: flex; flex-direction: column; gap: 16px; max-width: 640px;
    margin: 0 auto; padding: 24px; box-sizing: border-box; }
  header { display: flex; align-items: center; justify-content: space-between; }
  h1 { font-size: 18px; font-weight: 600; margin: 0; }
  .status { font-size: 12px; padding: 4px 10px; border-radius: 999px; border: 1px solid #3e3e3e;
    text-transform: uppercase; letter-spacing: 0.04em; }
  .status-listening { color: #3cfa44; border-color: #3cfa44; }
  .status-error { color: #ff453a; border-color: #ff453a; }
  .card { background: #2e2e2e; border: 1px solid #3e3e3e; border-radius: 12px; padding: 16px;
    min-height: 96px; white-space: pre-wrap; word-break: break-word; }
  .interim { color: #919191; }
  form { display: flex; gap: 8px; }
  form[hidden] { display: none; }
  select { font: inherit; background: #2e2e2e; color: #e5e5e5; border: 1px solid #3e3e3e;
    border-radius: 8px; padding: 4px 8px; }
  input { flex: 1; font: inherit; padding: 8px 12px; border-radius: 8px; border: 1px solid #3e3e3e;
    background: #2e2e2e; color: #e5e5e5; }
  button { font: inherit; padding: 8px 16px; border-radius: 8px; border: 0; background: #3cfa44;
    color: #000; }
  .muted { color: #919191; font-size: 13px; margin: 0; }
  .history { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
  .history li { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .history button { padding: 4px 12px; font-size: 14px; }
  .history button:disabled { opacity: 0.5; }
`;

const TRANSCRIPT_TAIL_CHARS = 400;
const HISTORY_ON_PHONE = 5;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  children: Node[] = [],
): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
}

export function mountPhoneScreen(root: HTMLElement, options: PhoneOptions): PhoneScreen {
  const style = el('style', { textContent: STYLES });
  document.head.appendChild(style);

  const status = el('div', { className: 'status', textContent: 'Connecting' });
  const finalEl = el('span');
  const interimEl = el('span', { className: 'interim' });
  const input = el('input', {
    placeholder: 'Type what was said, e.g. solana is ripping',
    autocomplete: 'off',
  });
  const modeSelect = el('select', {}, [
    el('option', { value: 'continuous', textContent: 'Listen continuously' }),
    el('option', { value: 'on-demand', textContent: 'Listen on demand (long press, 10 s)' }),
  ]);
  const amountSelect = el(
    'select',
    {},
    options.orderAmounts.map((usd) =>
      el('option', { value: String(usd), textContent: '$' + String(usd) }),
    ),
  );
  const form = el('form', { hidden: !options.scripted }, [
    input,
    el('button', { type: 'submit', textContent: 'Say' }),
  ]);
  const historyList = el('ul', { className: 'history' });
  const shareStatus = el('p', { className: 'muted' });
  shareStatus.setAttribute('aria-live', 'polite');
  const transcript = el('section', { className: 'card' }, [finalEl, interimEl]);
  transcript.setAttribute('aria-live', 'polite');

  root.replaceChildren(
    el('main', { className: 'panel' }, [
      el('header', {}, [el('h1', { textContent: 'Heads Up' }), status]),
      transcript,
      el('label', { className: 'muted', textContent: 'Listening mode ' }, [modeSelect]),
      el('label', { className: 'muted', textContent: 'Testnet order amount ' }, [amountSelect]),
      form,
      el('h2', { className: 'muted', textContent: 'Recent cards' }),
      historyList,
      shareStatus,
      el('p', {
        className: 'muted',
        textContent:
          'Long press: listen on or off. Tap: buy on testnet. Swipe: card history. Double tap: exit.',
      }),
      el('p', {
        className: 'muted',
        textContent: 'Testnet only. Not financial advice. Audio is never stored.',
      }),
    ]),
  );

  let sayHandler: ((text: string) => void) | null = null;
  let modeHandler: ((mode: ListeningMode) => void) | null = null;
  let amountHandler: ((usd: number) => void) | null = null;
  let shareHandler: ((card: PhoneCard) => Promise<void>) | null = null;
  // The list is rebuilt on every new card; this keeps a share in flight from being sent twice.
  const sharing = new Set<string>();
  const sharingButtons = new Map<string, HTMLButtonElement>();

  const shareButton = (card: PhoneCard) => {
    const button = el('button', {
      type: 'button',
      textContent: 'Share to Telegram',
      disabled: sharing.has(card.id),
    });
    if (sharing.has(card.id)) sharingButtons.set(card.id, button);
    button.addEventListener('click', () => {
      if (!shareHandler || sharing.has(card.id)) return;
      sharing.add(card.id);
      sharingButtons.set(card.id, button);
      button.disabled = true;
      shareStatus.textContent = 'Sharing ' + card.symbol + '...';
      shareHandler(card)
        .then(() => (shareStatus.textContent = card.symbol + ' shared to Telegram'))
        .catch((err: unknown) => {
          shareStatus.textContent = err instanceof Error ? err.message : String(err);
        })
        .finally(() => {
          sharing.delete(card.id);
          const current = sharingButtons.get(card.id);
          sharingButtons.delete(card.id);
          if (current) current.disabled = false;
        });
    });
    return button;
  };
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
    onOrderUsdChange(handler) {
      amountHandler = handler;
    },
    setHistory(cards) {
      historyList.replaceChildren(
        ...cards
          .slice(0, HISTORY_ON_PHONE)
          .map((card) =>
            el('li', {}, [
              el('span', { textContent: card.symbol + '  ' + card.name }),
              shareButton(card),
            ]),
          ),
      );
    },
    onShare(handler) {
      shareHandler = handler;
    },
  };
}
