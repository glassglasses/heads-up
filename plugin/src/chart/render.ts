import { sparkline } from './sparkline.ts';

export const CHART_WIDTH = 288;
export const CHART_HEIGHT = 80;
const PADDING = 4;
const LINE_WIDTH = 2;
const DOT_RADIUS = 3;
const DASH = [4, 6];
// The glasses render 16 levels of green; black is off, so the background costs nothing.
const OFF = '#000';
const LINE = '#fff';
const REFERENCE = '#555';

/** Draws the series as a PNG for `updateImageRawData`; `null` gives a blank image. */
export async function renderSparkline(values: readonly number[] | null): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = CHART_WIDTH;
  canvas.height = CHART_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d canvas unavailable');
  ctx.fillStyle = OFF;
  ctx.fillRect(0, 0, CHART_WIDTH, CHART_HEIGHT);
  const geometry = values
    ? sparkline(values, { width: CHART_WIDTH, height: CHART_HEIGHT, padding: PADDING })
    : null;
  if (geometry) {
    ctx.strokeStyle = REFERENCE;
    ctx.lineWidth = 1;
    ctx.setLineDash(DASH);
    ctx.beginPath();
    ctx.moveTo(PADDING, geometry.baselineY);
    ctx.lineTo(CHART_WIDTH - PADDING, geometry.baselineY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = LINE;
    ctx.lineWidth = LINE_WIDTH;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    geometry.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
    const last = geometry.points.at(-1);
    if (last) {
      ctx.fillStyle = LINE;
      ctx.beginPath();
      ctx.arc(last.x, last.y, DOT_RADIUS, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('chart PNG encoding failed');
  return new Uint8Array(await blob.arrayBuffer());
}
