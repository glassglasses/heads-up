import { candlesticks, type Candle } from './candles.ts';

export const CHART_WIDTH = 288;
export const CHART_HEIGHT = 80;
const PADDING = 4;
const DASH = [4, 6];
// The glasses render 16 levels of green; black is off, so the background costs nothing.
const OFF = '#000';
const LINE = '#fff';
const REFERENCE = '#555';
// Below this a hollow outline would look filled anyway.
const MIN_HOLLOW_HEIGHT = 3;

/**
 * Draws hourly candles as a PNG for `updateImageRawData`; `null` gives a blank image.
 * The display has one colour, so rising candles are filled and falling ones hollow.
 */
export async function renderCandles(candles: readonly Candle[] | null): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = CHART_WIDTH;
  canvas.height = CHART_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d canvas unavailable');
  ctx.fillStyle = OFF;
  ctx.fillRect(0, 0, CHART_WIDTH, CHART_HEIGHT);
  const geometry = candles
    ? candlesticks(candles, { width: CHART_WIDTH, height: CHART_HEIGHT, padding: PADDING })
    : null;
  if (geometry) {
    ctx.strokeStyle = REFERENCE;
    ctx.lineWidth = 1;
    ctx.setLineDash(DASH);
    ctx.beginPath();
    ctx.moveTo(PADDING, geometry.baselineY + 0.5);
    ctx.lineTo(CHART_WIDTH - PADDING, geometry.baselineY + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = LINE;
    for (const bar of geometry.bars) {
      const bodyBottom = bar.bodyTop + bar.bodyHeight;
      // Wick above and below the body only, so a hollow body stays empty inside.
      ctx.fillRect(bar.wickX, bar.highY, 1, bar.bodyTop - bar.highY);
      ctx.fillRect(bar.wickX, bodyBottom, 1, bar.lowY - bodyBottom + 1);
      if (bar.rising || bar.bodyHeight < MIN_HOLLOW_HEIGHT) {
        ctx.fillRect(bar.x, bar.bodyTop, bar.width, bar.bodyHeight);
      } else {
        ctx.strokeStyle = LINE;
        ctx.strokeRect(bar.x + 0.5, bar.bodyTop + 0.5, bar.width - 1, bar.bodyHeight - 1);
      }
    }
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('chart PNG encoding failed');
  return new Uint8Array(await blob.arrayBuffer());
}
