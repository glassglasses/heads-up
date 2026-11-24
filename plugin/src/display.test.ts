import {
  StartUpPageCreateResult,
  type EvenAppBridge,
  type TextContainerUpgrade,
} from '@evenrealities/even_hub_sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RENDER_DEBOUNCE_MS, createDisplay } from './display.ts';
import type { Screen } from './screen.ts';

const initial: Screen = { status: 'mic off', body: 'Heads Up', hint: 'Long press to listen' };
const area = { width: 288, height: 80 };

function fakeBridge(accept: (write: TextContainerUpgrade) => Promise<boolean>) {
  const writes: string[] = [];
  const bridge = {
    createStartUpPageContainer: () => Promise.resolve(StartUpPageCreateResult.success),
    textContainerUpgrade: async (write: TextContainerUpgrade) => {
      const ok = await accept(write);
      if (ok) writes.push(`${String(write.containerName)}=${String(write.content)}`);
      return ok;
    },
  } as unknown as EvenAppBridge;
  return { bridge, writes };
}

const tick = () => vi.advanceTimersByTimeAsync(RENDER_DEBOUNCE_MS);

describe('createDisplay', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('writes only the parts that changed', async () => {
    const { bridge, writes } = fakeBridge(() => Promise.resolve(true));
    const display = await createDisplay(bridge, initial, area);
    display.show({ ...initial, body: 'SOL  Solana' });
    await tick();
    expect(writes).toEqual(['frame=SOL  Solana']);
  });

  it('sends a blank part as a space so the old text is replaced', async () => {
    const { bridge, writes } = fakeBridge(() => Promise.resolve(true));
    const display = await createDisplay(bridge, initial, area);
    display.show({ ...initial, hint: '' });
    await tick();
    expect(writes).toEqual(['hint= ']);
  });

  it('retries a rejected part without rewriting the parts already drawn', async () => {
    let rejectBody = true;
    const { bridge, writes } = fakeBridge((write) => {
      if (write.containerName === 'frame' && rejectBody) {
        rejectBody = false;
        return Promise.resolve(false);
      }
      return Promise.resolve(true);
    });
    const display = await createDisplay(bridge, initial, area);
    display.show({ status: 'mic on', body: 'SOL', hint: 'tap' });
    await tick();
    await tick();
    expect(writes).toEqual(['status=mic on', 'frame=SOL', 'hint=tap']);
  });

  it('never lets an older screen land after a newer one', async () => {
    let release: () => void = () => {};
    let first = true;
    const { bridge, writes } = fakeBridge(() => {
      if (!first) return Promise.resolve(true);
      first = false;
      return new Promise((resolve) => (release = () => resolve(true)));
    });
    const display = await createDisplay(bridge, initial, area);
    display.show({ status: 'mic on', body: 'old', hint: 'old hint' });
    await tick();
    display.show({ status: 'mic on', body: 'new', hint: 'new hint' });
    await tick();
    release();
    await tick();
    expect(writes).toEqual(['status=mic on', 'frame=new', 'hint=new hint']);
  });

  it('gives up after a few failures and starts again on the next screen', async () => {
    let calls = 0;
    const { bridge, writes } = fakeBridge(() => {
      calls++;
      return Promise.resolve(calls > 4);
    });
    const display = await createDisplay(bridge, initial, area);
    display.show({ ...initial, body: 'a' });
    for (let i = 0; i < 6; i++) await tick();
    const afterGivingUp = calls;
    display.show({ ...initial, body: 'b' });
    await tick();
    expect([afterGivingUp, writes]).toEqual([4, ['frame=b']]);
  });
});
