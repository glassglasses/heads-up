import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk';

export type Gesture =
  'tap' | 'double-tap' | 'swipe-up' | 'swipe-down' | 'long-press' | 'long-press-release' | 'exit';

const GESTURES: Partial<Record<OsEventTypeList, Gesture>> = {
  [OsEventTypeList.CLICK_EVENT]: 'tap',
  [OsEventTypeList.DOUBLE_CLICK_EVENT]: 'double-tap',
  [OsEventTypeList.SCROLL_TOP_EVENT]: 'swipe-up',
  [OsEventTypeList.SCROLL_BOTTOM_EVENT]: 'swipe-down',
  [OsEventTypeList.LONG_PRESS_EVENT]: 'long-press',
  [OsEventTypeList.LONG_PRESS_RELEASE_EVENT]: 'long-press-release',
  [OsEventTypeList.SYSTEM_EXIT_EVENT]: 'exit',
  [OsEventTypeList.ABNORMAL_EXIT_EVENT]: 'exit',
};

// CLICK_EVENT is 0 and protobuf drops zero values, so a tap arrives as an
// envelope without eventType. The default must apply only when the envelope exists,
// otherwise every audio frame would read as a tap.
function eventTypeOf(envelope?: { eventType?: OsEventTypeList }): OsEventTypeList | null {
  if (!envelope) return null;
  return envelope.eventType ?? OsEventTypeList.CLICK_EVENT;
}

export function gestureOf(event: EvenHubEvent): Gesture | null {
  const type = eventTypeOf(event.sysEvent) ?? eventTypeOf(event.textEvent);
  if (type === null) return null;
  return GESTURES[type] ?? null;
}
