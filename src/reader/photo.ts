import sharp from "sharp";

/** Side of the small picture that is searched for the paper. */
const GRID = 160;
/** Pixels the model gets: enough for small print, few enough to answer in seconds. */
const MAX_PIXELS = 2_200_000;
const TARGET_WIDTH = 1200;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The brightness that separates paper from the table best (Otsu). */
function splitLevel(pixels: Uint8Array): number {
  const counts = new Array<number>(256).fill(0);
  for (const p of pixels) counts[p]!++;
  const sum = counts.reduce((a, c, i) => a + c * i, 0);
  let level = 128;
  let best = 0;
  let below = 0;
  let sumBelow = 0;
  for (let i = 0; i < 256; i++) {
    below += counts[i]!;
    sumBelow += counts[i]! * i;
    const above = pixels.length - below;
    if (below === 0 || above === 0) continue;
    const gap = sumBelow / below - (sum - sumBelow) / above;
    const spread = below * above * gap * gap;
    if (spread > best) {
      best = spread;
      level = i;
    }
  }
  return level;
}

/** Finds the largest bright patch. `undefined` when the photo has no clear sheet of paper. */
export function findPaper(pixels: Uint8Array, width: number, height: number): Box | undefined {
  const level = splitLevel(pixels);
  const seen = new Uint8Array(pixels.length);
  let best: (Box & { size: number }) | undefined;
  for (let start = 0; start < pixels.length; start++) {
    if (seen[start] || pixels[start]! <= level) continue;
    const stack = [start];
    seen[start] = 1;
    let size = 0;
    let [x0, x1, y0, y1] = [width, 0, height, 0];
    while (stack.length > 0) {
      const at = stack.pop()!;
      const x = at % width;
      const y = (at - x) / width;
      size++;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (const next of [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width]) {
        if (next >= 0 && next < pixels.length && !seen[next] && pixels[next]! > level) {
          seen[next] = 1;
          stack.push(next);
        }
      }
    }
    if (!best || size > best.size) best = { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1, size };
  }
  if (!best) return undefined;
  const area = best.width * best.height;
  const share = area / pixels.length;
  // A slanted sheet fills most of its frame; a lamp or a table edge does not.
  if (share < 0.06 || share > 0.92 || best.size / area < 0.55) return undefined;
  return { left: best.left, top: best.top, width: best.width, height: best.height };
}

/** Turns, cuts out the paper and scales the photo so that small print stays readable for the model. */
export async function preparePhoto(photo: Buffer): Promise<Buffer> {
  const upright = await sharp(photo, { failOn: "none" }).rotate().toBuffer({ resolveWithObject: true });
  const { width, height } = upright.info;

  const small = await sharp(upright.data)
    .resize({ width: GRID, height: GRID, fit: "inside" })
    .flatten({ background: "#fff" })
    .greyscale()
    .blur(1.2)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const grey = new Uint8Array(small.data.length / small.info.channels);
  for (let i = 0; i < grey.length; i++) grey[i] = small.data[i * small.info.channels]!;
  const paper = findPaper(grey, small.info.width, small.info.height);

  let area: Box = { left: 0, top: 0, width, height };
  if (paper) {
    const kx = width / small.info.width;
    const ky = height / small.info.height;
    const margin = 2;
    const left = Math.max(0, Math.floor((paper.left - margin) * kx));
    const top = Math.max(0, Math.floor((paper.top - margin) * ky));
    area = {
      left,
      top,
      width: Math.min(width - left, Math.ceil((paper.width + 2 * margin) * kx)),
      height: Math.min(height - top, Math.ceil((paper.height + 2 * margin) * ky)),
    };
  }
  const scale = Math.min(TARGET_WIDTH / area.width, Math.sqrt(MAX_PIXELS / (area.width * area.height)), 3);
  return sharp(upright.data)
    .extract(area)
    .resize({ width: Math.max(1, Math.round(area.width * scale)), kernel: "lanczos3" })
    .flatten({ background: "#fff" })
    .jpeg({ quality: 88 })
    .toBuffer();
}
