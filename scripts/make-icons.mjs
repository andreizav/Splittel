// Draws every icon from one shape. Run by hand after changing it: node scripts/make-icons.mjs
import { mkdir, writeFile } from "node:fs/promises";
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

// The same mark for Android, as vector drawings.
const paper = (x, y) =>
  `M${x},${y + 246}V${y + 18}a18,18 0,0 1,18 -18h80a18,18 0,0 1,18 18V${y + 246}` +
  "l-19.333,26l-19.333,-26l-19.333,26l-19.333,-26l-19.333,26l-19.335,-26z";
const bars = (x, y, from, to) =>
  [66, 118, 170]
    .map((dy, i) => {
      const width = (i === 0 ? 0.62 : 1) * (to - from) - 18;
      return `M${x + from + 9},${y + dy}h${width}a9,9 0,0 1,0 18h${-width}a9,9 0,0 1,0 -18z`;
    })
    .join("");
const left = [134, 104, 26, 92];
const right = [262, 136, 24, 90];
const path = (data, colour, rule = "") => `        <path android:fillColor="${colour}"${rule} android:pathData="${data}" />`;
const vector = (size, scale, paths) => `<?xml version="1.0" encoding="utf-8"?>
<!-- Drawn by scripts/make-icons.mjs. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="${size}dp"
    android:height="${size}dp"
    android:viewportWidth="512"
    android:viewportHeight="512">
    <group android:pivotX="256" android:pivotY="256" android:scaleX="${scale}" android:scaleY="${scale}">
${paths.join("\n")}
    </group>
</vector>
`;
const coloured = (papers, inks) => [
  path(paper(left[0], left[1]), papers[0]),
  path(bars(...left), inks[0]),
  path(paper(right[0], right[1]), papers[1]),
  path(bars(...right), inks[1]),
];
const cut = [left, right].map((h) => path(paper(h[0], h[1]) + bars(...h), "#FFFFFFFF", ' android:fillType="evenOdd"'));
const res = `${root}android/app/src/main/res`;
await Promise.all([
  // Launchers show the middle 72 of 108 dp.
  writeFile(`${res}/drawable/ic_mark.xml`, vector(108, 0.72, coloured(["#FFFFFFFF", "#FF8FF0C4"], ["#FF0B7A55", "#FF0B5C41"]))),
  writeFile(`${res}/drawable/ic_mark_mono.xml`, vector(108, 0.72, cut)),
  writeFile(`${res}/drawable/splash.xml`, vector(200, 1, coloured(["#FF0B7A55", "#FF5FD6A5"], ["#FFFFFFFF", "#FF06281B"]))),
  // Android 7 has no adaptive icons.
  png(svg(bigger, { bg: GREEN, radius: 116 }), 192, `${res}/mipmap-xxhdpi/ic_launcher.png`),
]);
