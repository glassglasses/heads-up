import { waitForEvenAppBridge } from '@evenrealities/even_hub_sdk';
import { createDisplay } from './display';
import { gestureOf } from './input';
import { mountPhoneScreen } from './phone';

const EXIT_WITH_CONFIRMATION = 1;
const IDLE_TEXT = 'Heads Up\n\nTap, swipe or long press to test input.\nDouble tap to exit.';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('#app not found');
const phone = mountPhoneScreen(root);

try {
  const bridge = await waitForEvenAppBridge();
  const display = await createDisplay(bridge, IDLE_TEXT);
  phone.setStatus('ready', 'Connected');

  const unsubscribe = bridge.onEvenHubEvent((event) => {
    const gesture = gestureOf(event);
    if (!gesture) return;
    if (gesture === 'exit') {
      unsubscribe();
      return;
    }
    if (gesture === 'double-tap') {
      void bridge.shutDownPageContainer(EXIT_WITH_CONFIRMATION);
      return;
    }
    phone.setLastGesture(gesture);
    display.show(`Heads Up\n\nLast gesture: ${gesture}\nDouble tap to exit.`);
  });
} catch (err) {
  phone.setStatus('error', err instanceof Error ? err.message : String(err));
  throw err;
}
