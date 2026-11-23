export type Status = 'connecting' | 'ready' | 'error';

export interface PhoneScreen {
  setStatus(kind: Status, text: string): void;
  setLastGesture(gesture: string): void;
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
  .status-ready { color: #3cfa44; border-color: #3cfa44; }
  .status-error { color: #ff453a; border-color: #ff453a; }
  .card { background: #2e2e2e; border: 1px solid #3e3e3e; border-radius: 12px; padding: 16px; }
  .muted { color: #919191; font-size: 13px; }
`;

export function mountPhoneScreen(root: HTMLElement): PhoneScreen {
  root.innerHTML = `
    <main class="panel">
      <header>
        <h1>Heads Up</h1>
        <div id="status" class="status">Connecting</div>
      </header>
      <section class="card">Last gesture: <strong id="gesture">none</strong></section>
      <p class="muted">Testnet only. Not financial advice.</p>
    </main>
  `;
  const style = document.createElement('style');
  style.textContent = STYLES;
  document.head.appendChild(style);

  const status = root.querySelector<HTMLDivElement>('#status');
  const gesture = root.querySelector<HTMLElement>('#gesture');
  if (!status || !gesture) throw new Error('phone screen failed to mount');

  return {
    setStatus(kind, text) {
      status.className = `status status-${kind}`;
      status.textContent = text;
    },
    setLastGesture(name) {
      gesture.textContent = name;
    },
  };
}
