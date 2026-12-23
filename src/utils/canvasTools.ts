/**
 * Canvas drawing operations: Brush, Eraser, Line, Rectangle, Circle, Flood Fill
 */

export interface Point {
  x: number;
  y: number;
}

export type ToolType = 'brush' | 'eraser' | 'hand' | 'line' | 'rect' | 'circle' | 'bucket' | 'picker';

export interface RectBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function hexToRgba(hex: string): [number, number, number, number] {
  let c = hex.replace('#', '');
  if (c.length === 3) {
    c = c.split('').map(x => x + x).join('');
  }
  const num = parseInt(c, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255, 255];
}

/**
 * Flood fill (paint bucket) algorithm on canvas context with anti-aliased
 * edge decontamination so filled regions meet strokes cleanly with no halo.
 */
export function floodFill(
  ctx: CanvasRenderingContext2D,
  startX: number,
  startY: number,
  fillColorHex: string,
  width: number,
  height: number
) {
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  if (sx < 0 || sx >= width || sy < 0 || sy >= height) return;

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  const [fr, fg, fb, fa] = hexToRgba(fillColorHex);

  const startIdx = (sy * width + sx) * 4;
  const targetR = data[startIdx];
  const targetG = data[startIdx + 1];
  const targetB = data[startIdx + 2];
  const targetA = data[startIdx + 3];

  // Already same color?
  if (targetR === fr && targetG === fg && targetB === fb && targetA === fa) {
    return;
  }

  function matches(idx: number): boolean {
    const dr = Math.abs(data[idx] - targetR);
    const dg = Math.abs(data[idx + 1] - targetG);
    const db = Math.abs(data[idx + 2] - targetB);
    const da = Math.abs(data[idx + 3] - targetA);
    const maxDiff = Math.max(dr, dg, db, da);
    return maxDiff <= 52 && dr + dg + db + da <= 145;
  }

  // state: 0 = unseen, 1 = filled, 2 = border fringe processed
  const state = new Uint8Array(width * height);
  const queue: number[] = [sy * width + sx];
  const filledPixels: number[] = [];
  state[sy * width + sx] = 1;

  while (queue.length > 0) {
    const pIdx = queue.pop()!;
    filledPixels.push(pIdx);

    const offset = pIdx * 4;
    data[offset] = fr;
    data[offset + 1] = fg;
    data[offset + 2] = fb;
    data[offset + 3] = fa;

    const x = pIdx % width;
    const y = (pIdx - x) / width;

    if (x + 1 < width) {
      const nIdx = pIdx + 1;
      if (state[nIdx] === 0 && matches(nIdx * 4)) {
        state[nIdx] = 1;
        queue.push(nIdx);
      }
    }
    if (x - 1 >= 0) {
      const nIdx = pIdx - 1;
      if (state[nIdx] === 0 && matches(nIdx * 4)) {
        state[nIdx] = 1;
        queue.push(nIdx);
      }
    }
    if (y + 1 < height) {
      const nIdx = pIdx + width;
      if (state[nIdx] === 0 && matches(nIdx * 4)) {
        state[nIdx] = 1;
        queue.push(nIdx);
      }
    }
    if (y - 1 >= 0) {
      const nIdx = pIdx - width;
      if (state[nIdx] === 0 && matches(nIdx * 4)) {
        state[nIdx] = 1;
        queue.push(nIdx);
      }
    }
  }

  // Decontaminate 8-connected anti-aliased edge pixels touching the filled region
  const calcFrac = (p: number, t: number): number => {
    if (p < t) return t > 0 ? p / t : 0;
    if (p > t) return t < 255 ? (255 - p) / (255 - t) : 0;
    return 1;
  };

  for (let i = 0; i < filledPixels.length; i++) {
    const pIdx = filledPixels[i];
    const x = pIdx % width;
    const y = (pIdx - x) / width;

    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= width) continue;

        const nIdx = ny * width + nx;
        if (state[nIdx] !== 0) continue;
        state[nIdx] = 2;

        const offset = nIdx * 4;
        const r = data[offset];
        const g = data[offset + 1];
        const b = data[offset + 2];
        const a = data[offset + 3];

        const frac = Math.min(
          calcFrac(r, targetR),
          calcFrac(g, targetG),
          calcFrac(b, targetB),
          calcFrac(a, targetA)
        );

        if (frac > 0.02) {
          data[offset] = Math.max(0, Math.min(255, Math.round(r + frac * (fr - targetR))));
          data[offset + 1] = Math.max(0, Math.min(255, Math.round(g + frac * (fg - targetG))));
          data[offset + 2] = Math.max(0, Math.min(255, Math.round(b + frac * (fb - targetB))));
          data[offset + 3] = Math.max(0, Math.min(255, Math.round(a + frac * (fa - targetA))));
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Helper to determine if a pixel differs from the canvas background color.
 */
function isDrawnPixel(
  r: number,
  g: number,
  b: number,
  a: number,
  bgR: number,
  bgG: number,
  bgB: number
): boolean {
  if (a < 10) return false;
  const diff = Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB);
  return diff > 28;
}

/**
 * Extracts drawn strokes from source canvas and renders them as tinted ghost strokes
 * on targetCtx, ignoring background pixels.
 */
export function drawGhostStrokes(
  targetCtx: CanvasRenderingContext2D,
  sourceCanvas: HTMLCanvasElement,
  red: number,
  green: number,
  blue: number,
  opacity: number,
  width: number,
  height: number,
  bgColorHex: string = '#ffffff'
) {
  const sCtx = sourceCanvas.getContext('2d');
  if (!sCtx) return;
  const sData = sCtx.getImageData(0, 0, width, height);
  const s = sData.data;

  const tData = targetCtx.getImageData(0, 0, width, height);
  const t = tData.data;

  const [bgR, bgG, bgB] = hexToRgba(bgColorHex);

  const len = s.length;
  for (let i = 0; i < len; i += 4) {
    const r = s[i];
    const g = s[i + 1];
    const b = s[i + 2];
    const a = s[i + 3];

    if (isDrawnPixel(r, g, b, a, bgR, bgG, bgB)) {
      const diff = (Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB)) / 3;
      const strength = Math.max(0.35, Math.min(1, diff / 140));
      const alpha = Math.min(255, Math.round(strength * opacity * 255));
      if (alpha > t[i + 3]) {
        t[i] = red;
        t[i + 1] = green;
        t[i + 2] = blue;
        t[i + 3] = alpha;
      }
    }
  }

  targetCtx.putImageData(tData, 0, 0);
}

export interface ExtractedSelection {
  bounds: RectBounds;
  floatCanvas: HTMLCanvasElement;
  baseSnapshot: ImageData;
}

/**
 * Selects an entire connected object starting from either a single click point
 * or any drawn pixels inside a dragged selection box ("selecting one bit").
 * Extracts only the connected pixels onto a transparent floating canvas and clears
 * only those pixels on the base snapshot with bgColorHex.
 */
export function extractConnectedObject(
  ctx: CanvasRenderingContext2D,
  region: RectBounds,
  width: number,
  height: number,
  bgColorHex: string = '#ffffff',
  searchRadius: number = 12
): ExtractedSelection | null {
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  const [bgR, bgG, bgB, bgA] = hexToRgba(bgColorHex);

  const isDrawn = (px: number, py: number): boolean => {
    if (px < 0 || px >= width || py < 0 || py >= height) return false;
    const idx = (py * width + px) * 4;
    return isDrawnPixel(data[idx], data[idx + 1], data[idx + 2], data[idx + 3], bgR, bgG, bgB);
  };

  const visited = new Uint8Array(width * height);
  const queue: [number, number][] = [];

  if (region.width >= 4 || region.height >= 4) {
    // User dragged over a small bit of an object: seed all drawn pixels inside the dragged box
    const xStart = Math.max(0, region.x);
    const yStart = Math.max(0, region.y);
    const xEnd = Math.min(width - 1, region.x + region.width);
    const yEnd = Math.min(height - 1, region.y + region.height);

    for (let py = yStart; py <= yEnd; py++) {
      for (let px = xStart; px <= xEnd; px++) {
        if (isDrawn(px, py)) {
          const nIdx = py * width + px;
          if (!visited[nIdx]) {
            visited[nIdx] = 1;
            queue.push([px, py]);
          }
        }
      }
    }
  } else {
    // Single click: find nearest drawn pixel within searchRadius
    let startX = -1;
    let startY = -1;
    let minD = Infinity;

    for (let dy = -searchRadius; dy <= searchRadius; dy++) {
      for (let dx = -searchRadius; dx <= searchRadius; dx++) {
        const px = region.x + dx;
        const py = region.y + dy;
        if (isDrawn(px, py)) {
          const d = dx * dx + dy * dy;
          if (d < minD) {
            minD = d;
            startX = px;
            startY = py;
          }
        }
      }
    }

    if (startX !== -1) {
      visited[startY * width + startX] = 1;
      queue.push([startX, startY]);
    }
  }

  if (queue.length === 0) return null;

  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;

  const selectedPixels: number[] = [];
  const maxPixels = 250000;

  while (queue.length > 0 && selectedPixels.length < maxPixels) {
    const [cx, cy] = queue.pop()!;
    const pIdx = cy * width + cx;
    selectedPixels.push(pIdx);

    if (cx < minX) minX = cx;
    if (cx > maxX) maxX = cx;
    if (cy < minY) minY = cy;
    if (cy > maxY) maxY = cy;

    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
          const nIdx = ny * width + nx;
          if (!visited[nIdx]) {
            visited[nIdx] = 1;
            if (isDrawn(nx, ny)) {
              queue.push([nx, ny]);
            }
          }
        }
      }
    }
  }

  if (maxX === -1) return null;

  const bounds: RectBounds = {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };

  const floatCanvas = document.createElement('canvas');
  floatCanvas.width = bounds.width;
  floatCanvas.height = bounds.height;
  const fCtx = floatCanvas.getContext('2d');
  if (!fCtx) return null;

  const floatImg = fCtx.createImageData(bounds.width, bounds.height);
  const fData = floatImg.data;

  // Move selected pixels to floatCanvas and restore background color on baseSnapshot
  for (let i = 0; i < selectedPixels.length; i++) {
    const pIdx = selectedPixels[i];
    const px = pIdx % width;
    const py = Math.floor(pIdx / width);
    const srcOffset = pIdx * 4;
    const dstOffset = ((py - bounds.y) * bounds.width + (px - bounds.x)) * 4;

    fData[dstOffset] = data[srcOffset];
    fData[dstOffset + 1] = data[srcOffset + 1];
    fData[dstOffset + 2] = data[srcOffset + 2];
    fData[dstOffset + 3] = data[srcOffset + 3];

    data[srcOffset] = bgR;
    data[srcOffset + 1] = bgG;
    data[srcOffset + 2] = bgB;
    data[srcOffset + 3] = bgA;
  }

  fCtx.putImageData(floatImg, 0, 0);

  return {
    bounds,
    floatCanvas,
    baseSnapshot: imgData,
  };
}

/**
 * Finds the bounding box of a connected drawn object starting near (clickX, clickY).
 * Returns null if no drawn stroke is found in vicinity.
 */
export function findConnectedObjectBounds(
  ctx: CanvasRenderingContext2D,
  clickX: number,
  clickY: number,
  width: number,
  height: number,
  searchRadius: number = 12,
  bgColorHex: string = '#ffffff'
): RectBounds | null {
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  const [bgR, bgG, bgB] = hexToRgba(bgColorHex);

  const isDrawn = (px: number, py: number): boolean => {
    if (px < 0 || px >= width || py < 0 || py >= height) return false;
    const idx = (py * width + px) * 4;
    return isDrawnPixel(data[idx], data[idx + 1], data[idx + 2], data[idx + 3], bgR, bgG, bgB);
  };

  let startX = -1;
  let startY = -1;
  let minD = Infinity;

  for (let dy = -searchRadius; dy <= searchRadius; dy++) {
    for (let dx = -searchRadius; dx <= searchRadius; dx++) {
      const px = clickX + dx;
      const py = clickY + dy;
      if (isDrawn(px, py)) {
        const d = dx * dx + dy * dy;
        if (d < minD) {
          minD = d;
          startX = px;
          startY = py;
        }
      }
    }
  }

  if (startX === -1) return null;

  let minX = startX;
  let maxX = startX;
  let minY = startY;
  let maxY = startY;

  const visited = new Uint8Array(width * height);
  const queue: [number, number][] = [[startX, startY]];
  visited[startY * width + startX] = 1;

  let count = 0;
  const maxPixels = 200000;

  while (queue.length > 0 && count < maxPixels) {
    const [cx, cy] = queue.pop()!;
    count++;

    if (cx < minX) minX = cx;
    if (cx > maxX) maxX = cx;
    if (cy < minY) minY = cy;
    if (cy > maxY) maxY = cy;

    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
          const nIdx = ny * width + nx;
          if (!visited[nIdx]) {
            visited[nIdx] = 1;
            if (isDrawn(nx, ny)) {
              queue.push([nx, ny]);
            }
          }
        }
      }
    }
  }

  const pad = 3;
  const rx = Math.max(0, minX - pad);
  const ry = Math.max(0, minY - pad);
  const rw = Math.min(width - rx, maxX - minX + 1 + pad * 2);
  const rh = Math.min(height - ry, maxY - minY + 1 + pad * 2);

  return { x: rx, y: ry, width: rw, height: rh };
}

/**
 * Finds bounding box of all drawn artwork on canvas
 */
export function findAllArtworkBounds(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  bgColorHex: string = '#ffffff'
): RectBounds | null {
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  const [bgR, bgG, bgB] = hexToRgba(bgColorHex);

  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      if (isDrawnPixel(data[idx], data[idx + 1], data[idx + 2], data[idx + 3], bgR, bgG, bgB)) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX === -1) return null;
  const pad = 4;
  const rx = Math.max(0, minX - pad);
  const ry = Math.max(0, minY - pad);
  const rw = Math.min(width - rx, maxX - minX + 1 + pad * 2);
  const rh = Math.min(height - ry, maxY - minY + 1 + pad * 2);

  return { x: rx, y: ry, width: rw, height: rh };
}

