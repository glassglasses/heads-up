import { AudioEvent, OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk';
import { describe, expect, it } from 'vitest';
import { gestureOf } from './input';

describe('gestureOf', () => {
  it('reads a sysEvent without eventType as a tap', () => {
    expect(gestureOf({ sysEvent: {} } as EvenHubEvent)).toBe('tap');
  });

  it('reads a textEvent without eventType as a tap', () => {
    expect(gestureOf({ textEvent: {} } as EvenHubEvent)).toBe('tap');
  });

  it('ignores audio-only events', () => {
    const audio = new AudioEvent({ audioPcm: new Uint8Array(4) });
    expect(gestureOf({ audioEvent: audio })).toBeNull();
  });

  it.each([
    [OsEventTypeList.DOUBLE_CLICK_EVENT, 'double-tap'],
    [OsEventTypeList.SCROLL_TOP_EVENT, 'swipe-up'],
    [OsEventTypeList.SCROLL_BOTTOM_EVENT, 'swipe-down'],
    [OsEventTypeList.LONG_PRESS_EVENT, 'long-press'],
    [OsEventTypeList.LONG_PRESS_RELEASE_EVENT, 'long-press-release'],
    [OsEventTypeList.SYSTEM_EXIT_EVENT, 'exit'],
    [OsEventTypeList.ABNORMAL_EXIT_EVENT, 'exit'],
  ])('maps event type %s to %s', (eventType, gesture) => {
    expect(gestureOf({ sysEvent: { eventType } } as EvenHubEvent)).toBe(gesture);
  });

  it('ignores events with no gesture meaning', () => {
    const event = { sysEvent: { eventType: OsEventTypeList.IMU_DATA_REPORT } } as EvenHubEvent;
    expect(gestureOf(event)).toBeNull();
  });
});
