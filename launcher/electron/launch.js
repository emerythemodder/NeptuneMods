// Starts and stops games, and streams their logs to the window.

import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { join } from "node:path";
import { activeSession } from "./accounts.js";
import { addPlayTime, getInstance, updateInstance } from "./instances.js";
import { prepareLaunch } from "./minecraft.js";
import { paths } from "./paths.js";

const running = new Map();

export const isRunning = (id) => running.has(id);
export const runningIds = () => [...running.keys()];

/**
 * Prepares and starts an instance. `emit(channel, payload)` sends progress, log lines and
 * state changes to the window. Resolves once the game process has started.
 */
export async function play(id, emit, { session: sessionOverride } = {}) {
  if (running.has(id)) throw new Error("This instance is already running.");
  const inst = await getInstance(id);
  const session = sessionOverride ?? (await activeSession());
  const { java, args, gameDir, loaderVersion } = await prepareLaunch(inst, session, {
    memoryMb: inst.memoryMb,
    onProgress: (p) => emit("progress", { id, ...p }),
  });
  if (loaderVersion && !inst.loaderVersion) await updateInstance(id, { loaderVersion });

  // The token is on the command line; make sure it never reaches a log.
  const token = session.accessToken?.length >= 16 ? session.accessToken : null;
  const redact = (s) => (token ? s.split(token).join("<token>") : s);
  const log4j = new Log4jReader();
  const logFile = createWriteStream(join(paths.instance(id), "latest-launch.log"));
  const child = spawn(java, args, { cwd: gameDir, windowsHide: false });
  running.set(id, child);

  // Listen right away: "spawn" and "exit" can fire before any later await finishes.
  const started = new Promise((resolve, reject) => {
    child.once("spawn", resolve);
    child.once("error", (e) => {
      running.delete(id);
      logFile.end();
      emit("game-state", { id, running: false, code: -1 });
      reject(new Error(`Java couldn't start: ${e.message}`));
    });
  });
  const startedAt = Date.now();
  child.once("exit", async (code) => {
    running.delete(id);
    logFile.end();
    await addPlayTime(id, Date.now() - startedAt).catch(() => {});
    emit("game-state", { id, running: false, code });
  });

  const pipe = (stream) => {
    let buf = "";
    stream.on("data", (chunk) => {
      buf += chunk.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const raw of lines) {
        for (const line of log4j.push(raw)) {
          const clean = redact(line);
          logFile.write(`${clean}\n`);
          emit("log", { id, line: clean });
        }
      }
    });
  };
  pipe(child.stdout);
  pipe(child.stderr);

  await started;
  emit("game-state", { id, running: true });
  await updateInstance(id, { lastPlayed: new Date().toISOString() });
}

/**
 * Minecraft logs XML events (log4j) when launched with Mojang's logging config, so
 * launchers can parse them. This turns them back into plain "[time] [thread/LEVEL]: text"
 * lines and passes anything else through unchanged.
 */
export class Log4jReader {
  buf = null;

  push(line) {
    if (this.buf === null && !line.includes("<log4j:Event")) return [line];
    this.buf = this.buf === null ? line : `${this.buf}\n${line}`;
    if (!this.buf.includes("</log4j:Event>")) return [];
    const event = this.buf;
    this.buf = null;
    const attr = (name) => event.match(new RegExp(`${name}="([^"]*)"`))?.[1] ?? "";
    const cdata = (tag) => event.match(new RegExp(`<log4j:${tag}><!\\[CDATA\\[([\\s\\S]*?)\\]\\]></log4j:${tag}>`))?.[1];
    const time = new Date(Number(attr("timestamp"))).toTimeString().slice(0, 8);
    const head = `[${time}] [${attr("thread")}/${attr("level")}]: `;
    const out = (cdata("Message") ?? "").split("\n").map((l, i) => (i === 0 ? head + l : l));
    const thrown = cdata("Throwable");
    if (thrown) out.push(...thrown.trimEnd().split("\n"));
    return out;
  }
}

export function stop(id) {
  running.get(id)?.kill();
}
