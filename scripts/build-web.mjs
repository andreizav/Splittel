// Builds the page into dist/web-assets; the server puts app.js and app.css inside one HTML file.
import { cp, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = `${root}dist/web-assets`;

export async function buildWeb() {
  await mkdir(out, { recursive: true });
  const common = {
    absWorkingDir: root,
    bundle: true,
    minify: true,
    target: ["chrome109", "safari15.4", "firefox115"],
    logLevel: "warning",
  };
  await Promise.all([
    build({
      ...common,
      entryPoints: ["web/src/main.tsx"],
      outfile: `${out}/app.js`,
      format: "iife",
      jsx: "automatic",
      jsxImportSource: "preact",
      charset: "utf8",
      legalComments: "none",
    }),
    build({ ...common, entryPoints: ["web/src/app.css"], outfile: `${out}/app.css` }),
    cp(`${root}web/public`, out, { recursive: true }),
  ]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildWeb();
