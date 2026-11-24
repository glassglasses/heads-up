import { describe, expect, it } from 'vitest';
import { createGlassesChart } from './glasses-chart.ts';

const settle = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

function setup(send: (image: Uint8Array) => Promise<boolean> = () => Promise.resolve(true)) {
  const rendered: string[] = [];
  const errors: string[] = [];
  const chart = createGlassesChart<readonly number[]>({
    render: (values) => {
      rendered.push(values ? values.join(',') : 'blank');
      return Promise.resolve(new Uint8Array([1]));
    },
    send,
    onError: (err) => errors.push(err.message),
    settle: () => Promise.resolve(),
  });
  return { chart, rendered, errors };
}

describe('createGlassesChart', () => {
  it('draws a series once and skips repeats', async () => {
    const { chart, rendered } = setup();
    chart.show([1, 2]);
    await settle();
    chart.show([1, 2]);
    await settle();
    expect(rendered).toEqual(['1,2']);
  });

  it('fills a new image container even with a blank image', async () => {
    const { chart, rendered } = setup();
    chart.show(null);
    await settle();
    chart.show(null);
    await settle();
    expect(rendered).toEqual(['blank']);
  });

  it('sends only the latest series after a slow write', async () => {
    let finish: (ok: boolean) => void = () => {};
    let calls = 0;
    const { chart, rendered } = setup(() => {
      calls++;
      return calls === 1 ? new Promise((resolve) => (finish = resolve)) : Promise.resolve(true);
    });
    chart.show([1, 2]);
    await settle();
    chart.show([3, 4]);
    chart.show([5, 6]);
    finish(true);
    await settle();
    expect(rendered).toEqual(['1,2', '5,6']);
  });

  it('clears the chart when asked', async () => {
    const { chart, rendered } = setup();
    chart.show([1, 2]);
    await settle();
    chart.show(null);
    await settle();
    expect(rendered).toEqual(['1,2', 'blank']);
  });

  it('blanks the area after a rejected write and retries on the next request', async () => {
    let ok = false;
    const { chart, rendered, errors } = setup((image) => {
      void image;
      const result = ok || rendered.at(-1) === 'blank';
      return Promise.resolve(result);
    });
    chart.show([1, 2]);
    await settle();
    ok = true;
    chart.show([1, 2]);
    await settle();
    expect([errors, rendered]).toEqual([['chart image update rejected'], ['1,2', 'blank', '1,2']]);
  });

  it('keeps a newer request when the write before it fails', async () => {
    let fail: () => void = () => {};
    let calls = 0;
    const { chart, rendered } = setup(() => {
      calls++;
      return calls === 1
        ? new Promise((resolve) => (fail = () => resolve(false)))
        : Promise.resolve(true);
    });
    chart.show([1, 2]);
    await settle();
    chart.show([3, 4]);
    fail();
    await settle();
    expect(rendered).toEqual(['1,2', 'blank', '3,4']);
  });
});
