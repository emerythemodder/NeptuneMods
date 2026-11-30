// Launcher-wide preferences, kept in settings.json.

import { readFile, writeFile } from "node:fs/promises";
import { paths } from "./paths.js";

const DEFAULTS = { defaultMemoryMb: 4096, openLogsOnLaunch: true, closeOnLaunch: false, bubbles: true, desktopBubbles: true };

export async function getSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(await readFile(paths.settings(), "utf8")) };
  } catch {
    return { ...DEFAULTS };
  }
}

export async function updateSettings(patch) {
  const current = await getSettings();
  const next = { ...current };
  if (patch.defaultMemoryMb !== undefined) {
    const mb = Math.round(Number(patch.defaultMemoryMb));
    if (!(mb >= 1024 && mb <= 65536)) throw new Error("Memory must be between 1 and 64 GB.");
    next.defaultMemoryMb = mb;
  }
  if (patch.openLogsOnLaunch !== undefined) next.openLogsOnLaunch = Boolean(patch.openLogsOnLaunch);
  if (patch.closeOnLaunch !== undefined) next.closeOnLaunch = Boolean(patch.closeOnLaunch);
  if (patch.bubbles !== undefined) next.bubbles = Boolean(patch.bubbles);
  if (patch.desktopBubbles !== undefined) next.desktopBubbles = Boolean(patch.desktopBubbles);
  await writeFile(paths.settings(), JSON.stringify(next, null, 2));
  return next;
}
