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

export const SCREEN_WIDTH = 576;
export const SCREEN_HEIGHT = 288;
const MAIN_CONTAINER_ID = 1;
const MAIN_CONTAINER_NAME = 'main';
const PADDING = 4;
const CHART_CONTAINER_ID = 2;
const CHART_CONTAINER_NAME = 'chart';
// The BLE render queue cannot keep up with per-token writes.
export const RENDER_DEBOUNCE_MS = 120;
const MAX_WRITE_RETRIES = 3;

export interface Display {
  show(content: string): void;
  /** Replaces the chart image in the top-right corner, which the card header leaves empty. */
  sendChart(image: Uint8Array): Promise<boolean>;
}

export interface ChartArea {
  width: number;
  height: number;
}

export async function createDisplay(
  bridge: EvenAppBridge,
  initial: string,
  chartArea: ChartArea,
): Promise<Display> {
  const main = new TextContainerProperty({
    xPosition: 0,
    yPosition: 0,
    width: SCREEN_WIDTH,
    height: SCREEN_HEIGHT,
    borderWidth: 0,
    paddingLength: PADDING,
    containerID: MAIN_CONTAINER_ID,
    containerName: MAIN_CONTAINER_NAME,
    content: initial,
    isEventCapture: 1,
  });
  const chart = new ImageContainerProperty({
    xPosition: SCREEN_WIDTH - chartArea.width - PADDING,
    yPosition: PADDING,
    width: chartArea.width,
    height: chartArea.height,
    containerID: CHART_CONTAINER_ID,
    containerName: CHART_CONTAINER_NAME,
  });
  const page = { containerTotalNum: 2, textObject: [main], imageObject: [chart] };
  const result = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page));
  // The startup page can only be created once per app session; a WebView reload must rebuild it.
  if (result === StartUpPageCreateResult.invalid) {
    const rebuilt = await bridge.rebuildPageContainer(new RebuildPageContainer(page));
    if (!rebuilt) throw new Error('rebuildPageContainer failed after a reload');
  } else if (result !== StartUpPageCreateResult.success) {
    throw new Error(`createStartUpPageContainer failed with code ${result}`);
  }

  let pending = initial;
  let rendered = initial;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = async () => {
    timer = null;
    const content = pending;
    if (content === rendered) return;
    const ok = await bridge.textContainerUpgrade(
      new TextContainerUpgrade({
        containerID: MAIN_CONTAINER_ID,
        containerName: MAIN_CONTAINER_NAME,
        content,
      }),
    );
    if (!ok) throw new Error('textContainerUpgrade rejected');
    rendered = content;
  };

  let failures = 0;
  const schedule = () => {
    timer ??= setTimeout(() => {
      flush()
        .then(() => {
          failures = 0;
        })
        .catch((err: unknown) => {
          console.error('display write failed', err);
          if (++failures <= MAX_WRITE_RETRIES) schedule();
        });
    }, RENDER_DEBOUNCE_MS);
  };

  return {
    async sendChart(image) {
      const result = await bridge.updateImageRawData(
        new ImageRawDataUpdate({
          containerID: CHART_CONTAINER_ID,
          containerName: CHART_CONTAINER_NAME,
          imageData: image,
        }),
      );
      return result === ImageRawDataUpdateResult.success;
    },
    show(content) {
      pending = content;
      failures = 0;
      schedule();
    },
  };
}
