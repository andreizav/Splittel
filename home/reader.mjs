#!/usr/bin/env node
/**
 * Reads the receipts of Splittel with the AI model on this Mac.
 *
 *   node home/reader.mjs install     starts it now and at every login
 *   node home/reader.mjs status      is it running, does the server see it
 *   node home/reader.mjs uninstall   stops and removes it (the key stays)
 *   node home/reader.mjs run         runs it in this window
 *
 * The program calls the server itself, so nothing at home has to be open to the internet.
 * Photos and answers are never written to disk; the log has only times and errors.
 */
import { execFileSync } from "node:child_process";
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const SERVER = (process.env.SPLITTEL_URL ?? "https://splittel-production.up.railway.app").replace(/\/+$/, "");
const MODEL_API = process.env.READER_MODEL_API ?? "http://127.0.0.1:10100/inference/v1";
const MODEL =
  process.env.READER_MODEL ??
  "hf:magnitudedev/Qwen4-35B-A3B-GGUF/NVFP4/Qwen4-35B-A3B-NVFP4-00001-of-00002.gguf";

const LABEL = "com.andreizav.splittel.reader";
const HOME = join(homedir(), "Library/Application Support/Splittel Reader");
const KEY = process.env.READER_KEY_FILE ?? join(HOME, "key.pem");
const PROGRAM = join(HOME, "reader.mjs");
const AGENT = join(homedir(), "Library/LaunchAgents", `${LABEL}.plist`);
const LOG = join(homedir(), "Library/Logs/Splittel Reader.log");
const DOMAIN = `gui/${process.getuid?.()}`;

const say = (text) => console.log(`${new Date().toLocaleString("sv")} ${text}`);

/** Makes the key at the first start. Returns the public half for `READER_PUBLIC_KEY`. */
function publicKey() {
  if (!existsSync(KEY)) {
    mkdirSync(HOME, { recursive: true, mode: 0o700 });
    const { privateKey } = generateKeyPairSync("ed25519");
    writeFileSync(KEY, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" });
  }
  chmodSync(KEY, 0o600);
  return createPublicKey(readFileSync(KEY)).export({ type: "spki", format: "der" }).toString("base64");
}

async function callServer(key, method, path, body = "", signal) {
  const time = String(Date.now());
  const text = [time, method, path, createHash("sha256").update(body).digest("hex")].join("\n");
  return fetch(SERVER + path, {
    method,
    headers: {
      Authorization: `Reader ${time}.${sign(null, Buffer.from(text), key).toString("base64url")}`,
      ...(body ? { "Content-Type": "text/plain" } : {}),
    },
    ...(body ? { body } : {}),
    signal,
  });
}

async function modelIsThere() {
  try {
    const res = await fetch(`${MODEL_API}/models`, { signal: AbortSignal.timeout(5000) });
    return res.ok && (await res.json()).data.some((m) => m.id === MODEL);
  } catch {
    return false;
  }
}

/** The server chooses the question, this computer chooses the model and the limits. */
async function askModel(request) {
  const res = await fetch(`${MODEL_API}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      messages: request.messages,
      response_format: request.response_format,
      temperature: 0,
      reasoning_effort: "none",
      max_tokens: Math.min(Number(request.max_tokens) || 4000, 4000),
    }),
    // Nobody waits longer: the server reads the receipt itself after 45 seconds.
    signal: AbortSignal.timeout(50_000),
  });
  if (!res.ok) throw new Error(`the model answered ${res.status}`);
  return String((await res.json()).choices[0].message.content ?? "");
}

async function run() {
  publicKey();
  const key = createPrivateKey(readFileSync(KEY));
  let state = "";
  const now = (next) => {
    if (next !== state) say(next);
    state = next;
  };
  let pause = 2000;
  for (;;) {
    if (!(await modelIsThere())) {
      now("The model is off. Waiting for it.");
      await sleep(20_000);
      continue;
    }
    try {
      const res = await callServer(key, "GET", "/api/reader/next", "", AbortSignal.timeout(40_000));
      if (res.status !== 200 && res.status !== 204) throw new Error(`the server answered ${res.status}`);
      now("Ready for receipts.");
      pause = 2000;
      if (res.status === 204) continue;
      const job = await res.json();
      const start = Date.now();
      const answer = await askModel(job.request).catch((error) => {
        say(`The model failed: ${error.message}`);
        return "";
      });
      const sent = await callServer(key, "POST", `/api/reader/jobs/${job.id}`, answer, AbortSignal.timeout(20_000));
      const seconds = Math.round((Date.now() - start) / 1000);
      say(sent.status === 204 ? `A receipt took ${seconds} s.` : `An answer after ${seconds} s was not needed any more.`);
    } catch (error) {
      now(`No connection to the server: ${error.cause?.code ?? error.message}`);
      await sleep(pause);
      pause = Math.min(pause * 2, 10_000);
    }
  }
}

const launchctl = (...args) => {
  try {
    return execFileSync("launchctl", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return undefined;
  }
};

async function install() {
  const publicHalf = publicKey();
  copyFileSync(fileURLToPath(import.meta.url), PROGRAM);
  const xml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  writeFileSync(
    AGENT,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array>
    <string>${xml(realpathSync(process.execPath))}</string><string>${xml(PROGRAM)}</string><string>run</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>${xml(LOG)}</string>
  <key>StandardErrorPath</key><string>${xml(LOG)}</string>
</dict></plist>
`
  );
  launchctl("bootout", `${DOMAIN}/${LABEL}`);
  await sleep(1000);
  if (launchctl("bootstrap", DOMAIN, AGENT) === undefined) throw new Error("macOS did not start the program");
  console.log(`Installed. Public key: ${publicHalf}`);
}

function uninstall() {
  launchctl("bootout", `${DOMAIN}/${LABEL}`);
  for (const file of [AGENT, PROGRAM]) rmSync(file, { force: true });
  console.log(`Removed. The key is still in ${KEY}`);
}

async function status() {
  const running = /state = running/.test(launchctl("print", `${DOMAIN}/${LABEL}`) ?? "");
  const health = await fetch(`${SERVER}/health`, { signal: AbortSignal.timeout(10_000) }).then((r) => r.json(), () => ({}));
  console.log(`Program: ${running ? "running" : "not running"}`);
  console.log(`Model:   ${(await modelIsThere()) ? "answers" : "off"}`);
  console.log(`Server:  ${health.receipt_model === "online" ? "sees the program" : "does not see the program"}`);
  console.log(`Log:     ${LOG}`);
}

const commands = { run, install, uninstall, status, key: () => console.log(publicKey()) };
const command = commands[process.argv[2] ?? ""];
if (!command) {
  console.error("Usage: node home/reader.mjs run | install | uninstall | status | key");
  process.exit(1);
}
await command();
