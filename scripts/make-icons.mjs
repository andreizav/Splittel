// Draws every icon from one shape. Run by hand after changing it: node scripts/make-icons.mjs
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = fileURLToPath(new URL("..", import.meta.url));
const icons = `${root}web/public/icons`;

/** A receipt torn in two: the right half slides down. */
const half = (x, y, paper, ink, from, to) => {
  const teeth = [0, 1, 2].map((i) => `l${116 / 6} 26 l${116 / 6} -26`).join(" ");
  const bars = [66, 118, 170]
    .map((dy, i) => `<rect x="${x + from}" y="${y + dy}" width="${(i === 0 ? 0.62 : 1) * (to - from)}" height="18" rx="9" fill="${ink}"/>`)
    .join("");
  return `<path d="M${x} ${y + 246} V${y + 18} a18 18 0 0 1 18 -18 h80 a18 18 0 0 1 18 18 V${y + 246} l0 0 M${x} ${y + 246} ${teeth} V${y + 18} H${x} Z" fill="${paper}"/>${bars}`;
};
const mark = `${half(134, 104, "#ffffff", "#0b7a55", 26, 92)}${half(262, 136, "#8ff0c4", "#0b5c41", 24, 90)}`;
const svg = (body, { w = 512, h = 512, bg = "", radius = 0 } = {}) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${
      bg ? `<rect width="${w}" height="${h}" rx="${radius}" fill="${bg}"/>` : ""
    }${body}</svg>`
  );
const GREEN = "#0b7a55";
const bigger = `<g transform="translate(256 256) scale(1.18) translate(-256 -256)">${mark}</g>`;

await mkdir(icons, { recursive: true });
await mkdir(`${root}store`, { recursive: true });
const png = (source, size, file) => sharp(source, { density: 288 }).resize(size).png({ compressionLevel: 9 }).toFile(file);
await Promise.all([
  png(svg(bigger, { bg: GREEN, radius: 116 }), 192, `${icons}/icon-192.png`),
  png(svg(bigger, { bg: GREEN, radius: 116 }), 512, `${icons}/icon-512.png`),
  png(svg(mark, { bg: GREEN }), 512, `${icons}/maskable-512.png`),
  // Google Play rounds the corners itself.
  png(svg(bigger, { bg: GREEN }), 512, `${root}store/icon-512.png`),
  sharp(svg(`<g transform="translate(344 59)">${bigger}</g>`, { w: 1200, h: 630, bg: GREEN }))
    .png()
    .toFile(`${icons}/preview.png`),
]);
