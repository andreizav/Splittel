// Draws every icon from one shape. Run by hand after changing it: node scripts/make-icons.mjs
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = fileURLToPath(new URL("..", import.meta.url));
const icons = `${root}web/public/icons`;
const res = `${root}android/app/src/main/res`;
const GREEN = "#0b7a55";

/** A receipt torn in two: the right half slides down. The same paths serve SVG and Android. */
const paper = ({ x, y }) =>
  `M${x},${y + 246}V${y + 18}a18,18 0,0 1,18 -18h80a18,18 0,0 1,18 18V${y + 246}` +
  "l-19.333,26l-19.333,-26l-19.333,26l-19.333,-26l-19.333,26l-19.335,-26z";
const lines = ({ x, y, from, to }) =>
  [66, 118, 170]
    .map((dy, i) => {
      const width = (i === 0 ? 0.62 : 1) * (to - from) - 18;
      return `M${x + from + 9},${y + dy}h${width}a9,9 0,0 1,0 18h${-width}a9,9 0,0 1,0 -18z`;
    })
    .join("");
const left = { x: 134, y: 104, from: 26, to: 92 };
const right = { x: 262, y: 136, from: 24, to: 90 };
const coloured = ([leftPaper, rightPaper], [leftInk, rightInk]) => [
  [paper(left), leftPaper],
  [lines(left), leftInk],
  [paper(right), rightPaper],
  [lines(right), rightInk],
];
const onGreen = coloured(["#ffffff", "#8ff0c4"], [GREEN, "#0b5c41"]);
const onPage = coloured([GREEN, "#5fd6a5"], ["#ffffff", "#06281b"]);

// ------------------------------------------------------------------- pictures

const mark = onGreen.map(([d, fill]) => `<path d="${d}" fill="${fill}"/>`).join("");
const bigger = `<g transform="translate(256 256) scale(1.18) translate(-256 -256)">${mark}</g>`;
const svg = (body, { w = 512, h = 512, radius = 0 } = {}) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
      `<rect width="${w}" height="${h}" rx="${radius}" fill="${GREEN}"/>${body}</svg>`
  );
const png = (source, size, file) => sharp(source, { density: 288 }).resize(size).png({ compressionLevel: 9 }).toFile(file);

// ------------------------------------------------------------ Android drawings

const vector = (size, scale, paths, rule = "") => `<?xml version="1.0" encoding="utf-8"?>
<!-- Drawn by scripts/make-icons.mjs. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="${size}dp"
    android:height="${size}dp"
    android:viewportWidth="512"
    android:viewportHeight="512">
    <group android:pivotX="256" android:pivotY="256" android:scaleX="${scale}" android:scaleY="${scale}">
${paths.map(([d, fill]) => `        <path android:fillColor="${fill}"${rule} android:pathData="${d}" />`).join("\n")}
    </group>
</vector>
`;
const oneColour = [left, right].map((half) => [paper(half) + lines(half), "#ffffff"]);

await Promise.all([icons, `${root}store`, `${res}/drawable`, `${res}/mipmap-xxhdpi`].map((dir) => mkdir(dir, { recursive: true })));
await Promise.all([
  png(svg(bigger, { radius: 116 }), 192, `${icons}/icon-192.png`),
  png(svg(bigger, { radius: 116 }), 512, `${icons}/icon-512.png`),
  png(svg(mark), 512, `${icons}/maskable-512.png`),
  // Google Play rounds the corners itself.
  png(svg(bigger), 512, `${root}store/icon-512.png`),
  sharp(svg(`<g transform="translate(344 59)">${bigger}</g>`, { w: 1200, h: 630 })).png().toFile(`${icons}/preview.png`),
  // Launchers show the middle 72 of 108 dp.
  writeFile(`${res}/drawable/ic_mark.xml`, vector(108, 0.72, onGreen)),
  writeFile(`${res}/drawable/ic_mark_mono.xml`, vector(108, 0.72, oneColour, ' android:fillType="evenOdd"')),
  writeFile(`${res}/drawable/splash.xml`, vector(200, 1, onPage)),
  // Android 7 has no adaptive icons.
  png(svg(bigger, { radius: 116 }), 192, `${res}/mipmap-xxhdpi/ic_launcher.png`),
]);
