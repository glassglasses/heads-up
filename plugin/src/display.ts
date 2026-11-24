import {
  CreateStartUpPageContainer,
  ImageContainerProperty,
  ImageRawDataUpdate,
  ImageRawDataUpdateResult,
  RebuildPageContainer,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk';
import type { Screen } from './screen.ts';

export const SCREEN_WIDTH = 576;
export const SCREEN_HEIGHT = 288;
const BAR_HEIGHT = 34;
const BAR_PADDING = 2;
const FRAME_PADDING = 8;
const FRAME_BORDER = 1;
const FRAME_RADIUS = 8;
const FRAME_BORDER_COLOR = 10;
const DIM_TEXT = 2;
const CHART_INSET = FRAME_PADDING + FRAME_BORDER;
// Lines the bar text up with the text inside the frame.
const BAR_INSET = CHART_INSET - BAR_PADDING;
// The BLE render queue cannot keep up with per-token writes.
export const RENDER_DEBOUNCE_MS = 120;
const MAX_WRITE_RETRIES = 3;

type Part = keyof Screen;

const TEXT_IDS: Record<Part, { id: number; name: string }> = {
  status: { id: 1, name: 'status' },
  body: { id: 2, name: 'frame' },
  hint: { id: 3, name: 'hint' },
};
const CHART_ID = 4;
const CHART_NAME = 'chart';
const PARTS: readonly Part[] = ['status', 'body', 'hint'];
// The SDK does not say an empty upgrade clears a container, so a blank part is sent as a space.
const BLANK = ' ';
const drawn = (text: string) => (text === '' ? BLANK : text);

export interface Display {
  show(screen: Screen): void;
  /** Replaces the chart image in the frame's top-right corner. */
  sendChart(image: Uint8Array): Promise<boolean>;
}

export interface ChartArea {
  width: number;
  height: number;
}

function bar(part: Part, yPosition: number, content: string): TextContainerProperty {
  return new TextContainerProperty({
    xPosition: BAR_INSET,
    yPosition,
    width: SCREEN_WIDTH - 2 * BAR_INSET,
    height: BAR_HEIGHT,
    borderWidth: 0,
    paddingLength: BAR_PADDING,
    containerID: TEXT_IDS[part].id,
    containerName: TEXT_IDS[part].name,
    content: drawn(content),
    textColor: DIM_TEXT,
    isEventCapture: 0,
  });
}

function page(initial: Screen, chartArea: ChartArea) {
  const frame = new TextContainerProperty({
    xPosition: 0,
    yPosition: BAR_HEIGHT,
    width: SCREEN_WIDTH,
    height: SCREEN_HEIGHT - 2 * BAR_HEIGHT,
    borderWidth: FRAME_BORDER,
    borderColor: FRAME_BORDER_COLOR,
    borderRadius: FRAME_RADIUS,
    paddingLength: FRAME_PADDING,
    containerID: TEXT_IDS.body.id,
    containerName: TEXT_IDS.body.name,
    content: drawn(initial.body),
    isEventCapture: 1,
  });
  const chart = new ImageContainerProperty({
    xPosition: SCREEN_WIDTH - chartArea.width - CHART_INSET,
    yPosition: BAR_HEIGHT + CHART_INSET,
    width: chartArea.width,
    height: chartArea.height,
    containerID: CHART_ID,
    containerName: CHART_NAME,
  });
  return {
    containerTotalNum: 4,
    textObject: [
      bar('status', 0, initial.status),
      frame,
      bar('hint', SCREEN_HEIGHT - BAR_HEIGHT, initial.hint),
    ],
    imageObject: [chart],
  };
}

export async function createDisplay(
  bridge: EvenAppBridge,
  initial: Screen,
  chartArea: ChartArea,
): Promise<Display> {
  const layout = page(initial, chartArea);
  const result = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(layout));
  // The startup page can only be created once per app session; a WebView reload must rebuild it.
  if (result === StartUpPageCreateResult.invalid) {
    const rebuilt = await bridge.rebuildPageContainer(new RebuildPageContainer(layout));
    if (!rebuilt) throw new Error('rebuildPageContainer failed after a reload');
  } else if (result !== StartUpPageCreateResult.success) {
    throw new Error(`createStartUpPageContainer failed with code ${result}`);
  }

  let pending: Screen = initial;
  const rendered: Screen = {
    status: drawn(initial.status),
    body: drawn(initial.body),
    hint: drawn(initial.hint),
  };
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = async () => {
    for (const part of PARTS) {
      // Read per part: a screen shown during this flush replaces what is still to be written.
      const content = drawn(pending[part]);
      if (content === rendered[part]) continue;
      const ok = await bridge.textContainerUpgrade(
        new TextContainerUpgrade({
          containerID: TEXT_IDS[part].id,
          containerName: TEXT_IDS[part].name,
          content,
        }),
      );
      if (!ok) throw new Error(`textContainerUpgrade rejected for ${part}`);
      rendered[part] = content;
    }
  };

  let failures = 0;
  // Flushes run one after another so an older screen can never land after a newer one.
  let writes = Promise.resolve();
  const schedule = () => {
    timer ??= setTimeout(() => {
      timer = null;
      writes = writes.then(flush).then(
        () => {
          failures = 0;
        },
        (err: unknown) => {
          console.error('display write failed', err);
          if (++failures <= MAX_WRITE_RETRIES) schedule();
        },
      );
    }, RENDER_DEBOUNCE_MS);
  };

  return {
    async sendChart(image) {
      const result = await bridge.updateImageRawData(
        new ImageRawDataUpdate({
          containerID: CHART_ID,
          containerName: CHART_NAME,
          imageData: image,
        }),
      );
      return result === ImageRawDataUpdateResult.success;
    },
    show(screen) {
      pending = screen;
      failures = 0;
      schedule();
    },
  };
}
