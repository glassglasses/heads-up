// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { mountPhoneScreen, type PhoneCard, type PhoneScreen } from './phone.ts';

const sol: PhoneCard = { id: 'c1', symbol: 'SOL', name: 'Solana', pair: 'SOLUSDT' };
const btc: PhoneCard = { id: 'c2', symbol: 'BTC', name: 'Bitcoin', pair: 'BTCUSDT' };

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('mountPhoneScreen tiles', () => {
  let root: HTMLElement;
  let phone: PhoneScreen;

  beforeEach(() => {
    document.body.replaceChildren();
    root = document.createElement('div');
    document.body.append(root);
    phone = mountPhoneScreen(root, { scripted: false, orderAmounts: [25, 50, 100] });
  });

  const tileOf = (symbol: string) =>
    Array.from(root.querySelectorAll('.tile')).find((li) => li.textContent.includes(symbol));
  const shareButtonOf = (symbol: string) =>
    tileOf(symbol)?.querySelector('button') as HTMLButtonElement;

  it('updates a tile in place when its quote arrives, keeping focus on its button', () => {
    phone.setHistory([sol]);
    const button = shareButtonOf('SOL');
    button.focus();
    phone.setQuote('c1', { price: 187.4, changePercent: 6.2, spark: [180, 187.4] });
    expect([document.activeElement === button, tileOf('SOL')?.textContent]).toEqual([
      true,
      expect.stringContaining('187.40'),
    ]);
  });

  it('keeps focus on a tile when a new card is added above it', () => {
    phone.setHistory([sol]);
    const button = shareButtonOf('SOL');
    button.focus();
    phone.setHistory([btc, sol]);
    expect([document.activeElement === button, tileOf('BTC') !== undefined]).toEqual([true, true]);
  });

  it('drops evicted tiles and keeps the newest first', () => {
    phone.setHistory([sol]);
    phone.setHistory([btc]);
    expect(Array.from(root.querySelectorAll('.tile .symbol')).map((s) => s.textContent)).toEqual([
      'BTC',
    ]);
  });

  it('shows a failed quote as unavailable', () => {
    phone.setHistory([sol]);
    phone.setQuote('c1', null);
    expect(tileOf('SOL')?.textContent).toContain('Price unavailable');
  });

  it('ignores a quote for a card that is no longer listed', () => {
    phone.setHistory([sol]);
    phone.setHistory([btc]);
    phone.setQuote('c1', { price: 187.4, changePercent: 6.2 });
    expect(root.textContent).not.toContain('187.40');
  });

  it('sends one share while one is in flight, across list updates', async () => {
    let calls = 0;
    let finish: () => void = () => {};
    phone.onShare(() => {
      calls++;
      return new Promise<void>((resolve) => (finish = resolve));
    });
    phone.setHistory([sol]);
    shareButtonOf('SOL').click();
    phone.setHistory([btc, sol]);
    phone.setQuote('c1', { price: 187.4, changePercent: 6.2 });
    shareButtonOf('SOL').click();
    const disabledDuring = shareButtonOf('SOL').disabled;
    finish();
    await flush();
    expect([calls, disabledDuring, shareButtonOf('SOL').disabled]).toEqual([1, true, false]);
  });

  it('renders asset names as text, never as markup', () => {
    phone.setHistory([{ ...sol, name: '<img src=x onerror=alert(1)>' }]);
    expect([root.querySelector('img'), tileOf('SOL')?.textContent]).toEqual([
      null,
      expect.stringContaining('<img src=x onerror=alert(1)>'),
    ]);
  });

  it('arms and cancels an alert from a tile and mirrors the running alerts', async () => {
    const calls: string[] = [];
    phone.onAlert((card, arm) => {
      calls.push(`${card.pair}:${String(arm)}`);
      return Promise.resolve();
    });
    phone.setHistory([sol]);
    const alertButton = () => tileOf('SOL')?.querySelectorAll('button')[1] as HTMLButtonElement;
    alertButton().click();
    await flush();
    phone.setAlerts(['SOLUSDT']);
    const armed = alertButton().getAttribute('aria-pressed');
    alertButton().click();
    await flush();
    expect([calls, armed]).toEqual([['SOLUSDT:true', 'SOLUSDT:false'], 'true']);
  });
});

describe('mountPhoneScreen listening notice', () => {
  let root: HTMLElement;
  let phone: PhoneScreen;

  beforeEach(() => {
    document.body.replaceChildren();
    root = document.createElement('div');
    document.body.append(root);
    phone = mountPhoneScreen(root, { scripted: false, orderAmounts: [25, 50, 100] });
  });

  const notice = () => root.querySelector('.notice') as HTMLElement;
  const allowButton = () => notice().querySelector('button') as HTMLButtonElement;

  it('keeps the notice hidden until listening has to be confirmed', () => {
    expect(notice().hidden).toBe(true);
  });

  it('says that the people around are heard too', () => {
    expect(notice().textContent).toContain('people you are talking with');
  });

  it('says which spoken words reach the backend', () => {
    expect(notice().textContent).toContain('the few words you say after "odds on"');
  });

  it('explains the spoken odds query next to the gestures', () => {
    expect(root.querySelector('.gestures')?.textContent).toContain('Say "odds on PSG"');
  });

  it('shows the notice and waits for the wearer', async () => {
    let allowed = false;
    void phone.confirmListening().then(() => (allowed = true));
    await flush();
    expect([notice().hidden, allowed]).toEqual([false, false]);
  });

  it('resolves and hides the notice once listening is allowed', async () => {
    let allowed = false;
    void phone.confirmListening().then(() => (allowed = true));
    allowButton().click();
    await flush();
    expect([notice().hidden, allowed]).toEqual([true, true]);
  });
});

describe('order receipt on the phone', () => {
  const fill = { pair: 'SOLUSDT', qty: 0.36, avgPrice: 69.36, quoteSpent: 24.9696, partial: false };
  let root: HTMLElement;
  let phone: PhoneScreen;

  beforeEach(() => {
    root = document.createElement('div');
    document.body.replaceChildren(root);
    phone = mountPhoneScreen(root, { scripted: false, orderAmounts: [25, 50, 100] });
  });

  it('opens a Binance receipt with execution evidence and can reopen it after closing', () => {
    const dialog = root.querySelector('dialog') as HTMLDialogElement;
    const trigger = root.querySelector('.receipt-trigger') as HTMLButtonElement;
    expect(dialog.open).toBe(false);
    expect(trigger.hidden).toBe(true);
    phone.showOrderReceipt(
      {
        ...fill,
        receipt: { orderId: '3189295', tradeIds: ['725602'], executedAt: 1_800_000_000_000 },
      },
      'binance',
      'SOL',
    );
    expect(dialog.open).toBe(true);
    for (const text of [
      'Binance Spot Testnet',
      '0.36 SOL',
      '24.9696 USDT',
      '3189295',
      '725602',
      '2027-01-15T08:00:00.000Z',
    ]) {
      expect(dialog.textContent).toContain(text);
    }
    expect(dialog.querySelector('a')).toBeNull();
    dialog.querySelector('button')?.click();
    expect(dialog.open).toBe(false);
    trigger.click();
    expect(dialog.open).toBe(true);
  });

  it('shows the Hyperliquid partial fill and links only to its testnet transactions', () => {
    const hash = `0x${'1'.repeat(64)}`;
    phone.showOrderReceipt(
      { ...fill, partial: true, receipt: { orderId: '7', transactionHashes: [hash] } },
      'hyperliquid',
      'SOL',
    );
    const dialog = root.querySelector('dialog') as HTMLDialogElement;
    expect(dialog.textContent).toContain('Partially filled');
    expect(dialog.textContent).toContain('SOL perp');
    expect(dialog.textContent).toContain('24.9696 USDC');
    expect(dialog.querySelector('a')?.href).toBe(
      `https://app.hyperliquid-testnet.xyz/explorer/tx/${hash}`,
    );
    phone.showOrderReceipt(fill, 'binance', 'SOL');
    expect(dialog.querySelector('a')).toBeNull();
  });
});
