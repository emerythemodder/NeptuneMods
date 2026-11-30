// Instances: separate game folders, each with its own version, loader, mods and worlds.

import { randomBytes } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { assertInstanceId, paths } from "./paths.js";

const META = "instance.json";
const MODS_INDEX = "neptune-mods.json";

/** Folders inside the game directory for each kind of content. */
export const CONTENT_DIRS = { mod: "mods", resourcepack: "resourcepacks", shader: "shaderpacks" };

const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "instance";

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return fallback;
  }
}

export async function listInstances() {
  await mkdir(paths.instances(), { recursive: true });
  const out = [];
  for (const e of await readdir(paths.instances(), { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const meta = await readJson(join(paths.instance(e.name), META), null);
    if (meta) out.push(meta);
  }
  return out.sort((a, b) => (b.lastPlayed ?? b.created).localeCompare(a.lastPlayed ?? a.created));
}

export async function getInstance(id) {
  const meta = await readJson(join(paths.instance(assertInstanceId(id)), META), null);
  if (!meta) throw new Error("That instance doesn't exist anymore.");
  return meta;
}

const LOADERS = new Set(["vanilla", "fabric", "quilt", "forge", "neoforge"]);

function clean(input) {
  const name = String(input.name ?? "").trim().slice(0, 60);
  if (!name) throw new Error("Give the instance a name.");
  if (!/^\d+\.\d+(\.\d+)?$/.test(String(input.mcVersion))) throw new Error("Pick a Minecraft version.");
  if (!LOADERS.has(input.loader)) throw new Error("Pick a mod loader.");
  const memoryMb = Math.round(Number(input.memoryMb ?? 4096));
  if (!(memoryMb >= 1024 && memoryMb <= 65536)) throw new Error("Memory must be between 1 and 64 GB.");
  const icon = typeof input.icon === "string" && /^https:\/\/[^\s"]{3,500}$/.test(input.icon) ? input.icon : null;
  return {
    name,
    mcVersion: String(input.mcVersion),
    loader: input.loader,
    loaderVersion: typeof input.loaderVersion === "string" && input.loaderVersion ? input.loaderVersion : null,
    memoryMb,
    icon,
  };
}

/** Where a modpack instance came from, so it can show its source and offer updates later. */
function cleanPack(pack) {
  if (!pack || typeof pack !== "object") return null;
  const source = pack.source === "modrinth" || pack.source === "curseforge" ? pack.source : null;
  if (!source) return null;
  return { source, projectId: String(pack.projectId ?? ""), versionId: String(pack.versionId ?? ""), versionName: String(pack.versionName ?? "").slice(0, 80) };
}

export async function createInstance(input) {
  const fields = clean(input);
  const id = `${slug(fields.name)}-${randomBytes(3).toString("hex")}`;
  const meta = { id, ...fields, pack: cleanPack(input.pack), created: new Date().toISOString(), lastPlayed: null, playTimeMs: 0 };
  await mkdir(paths.gameDir(id), { recursive: true });
  await writeFile(join(paths.instance(id), META), JSON.stringify(meta, null, 2));
  return meta;
}

export async function updateInstance(id, patch) {
  const current = await getInstance(id);
  const next = { ...current, ...clean({ ...current, ...patch }) };
  // Changing the game version or loader invalidates a pinned loader version.
  if (patch.mcVersion !== undefined || patch.loader !== undefined) {
    if (patch.loaderVersion === undefined) next.loaderVersion = null;
    if (next.mcVersion !== current.mcVersion || next.loader !== current.loader) next.optifine = null;
  }
  if (patch.lastPlayed) next.lastPlayed = patch.lastPlayed;
  await writeFile(join(paths.instance(id), META), JSON.stringify(next, null, 2));
  return next;
}

/** OptiFine on a vanilla instance: { id, edition, preview } of the version it starts, or null. */
export async function setOptifine(id, optifine) {
  const current = await getInstance(id);
  current.optifine = optifine;
  await writeFile(join(paths.instance(id), META), JSON.stringify(current, null, 2));
  return current;
}

export async function addPlayTime(id, ms) {
  const current = await getInstance(id);
  current.playTimeMs = (current.playTimeMs ?? 0) + Math.max(0, Math.round(ms));
  await writeFile(join(paths.instance(id), META), JSON.stringify(current, null, 2));
}

/** Singleplayer worlds in the instance's saves folder, newest first. */
export async function listWorlds(id) {
  const dir = join(paths.gameDir(assertInstanceId(id)), "saves");
  let entries = [];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const level = await stat(join(dir, e.name, "level.dat")).catch(() => null);
    if (!level) continue;
    out.push({ name: e.name, lastPlayed: level.mtime.toISOString() });
  }
  return out.sort((a, b) => b.lastPlayed.localeCompare(a.lastPlayed));
}

/** Copies files the user picked into the right content folder: .jar to mods, .zip to resource packs. */
export async function addLocalFiles(id, files) {
  const added = [];
  for (const src of files) {
    const name = basename(src);
    const kind = /\.jar$/i.test(name) ? "mod" : /\.zip$/i.test(name) ? "resourcepack" : null;
    if (!kind) continue;
    const dir = join(paths.gameDir(assertInstanceId(id)), CONTENT_DIRS[kind]);
    await mkdir(dir, { recursive: true });
    await copyFile(src, join(dir, name));
    added.push({ kind, file: name });
  }
  return added;
}

export async function deleteInstance(id) {
  await rm(paths.instance(assertInstanceId(id)), { recursive: true, force: true });
}

/** Neptune keeps a small index of what it installed, so the list can show names and icons. */
export async function readModIndex(id) {
  return readJson(join(paths.instance(assertInstanceId(id)), MODS_INDEX), {});
}

export async function writeModIndex(id, index) {
  await writeFile(join(paths.instance(assertInstanceId(id)), MODS_INDEX), JSON.stringify(index, null, 2));
}

/** Files in the instance's mods, resource packs and shaders folders. */
export async function listContent(id) {
  const index = await readModIndex(id);
  const out = [];
  for (const [kind, dir] of Object.entries(CONTENT_DIRS)) {
    const full = join(paths.gameDir(id), dir);
    let files = [];
    try {
      files = await readdir(full);
    } catch {
      continue;
    }
    for (const file of files) {
      if (file.endsWith(".part")) continue;
      const enabled = !file.endsWith(".disabled");
      const base = enabled ? file : file.slice(0, -".disabled".length);
      const s = await stat(join(full, file)).catch(() => null);
      if (!s?.isFile() && kind === "mod") continue;
      out.push({ kind, file, base, enabled, size: s?.size ?? 0, ...(index[`${dir}/${base}`] ?? {}) });
    }
  }
  return out.sort((a, b) => (a.title ?? a.base).localeCompare(b.title ?? b.base));
}

function safeFile(name) {
  if (typeof name !== "string" || !name || name.includes("/") || name.includes("\\") || name.startsWith(".")) throw new Error("Invalid file");
  return name;
}

export async function setContentEnabled(id, kind, file, enabled) {
  const dir = join(paths.gameDir(assertInstanceId(id)), CONTENT_DIRS[kind] ?? "mods");
  const name = safeFile(file);
  const base = name.endsWith(".disabled") ? name.slice(0, -".disabled".length) : name;
  await rename(join(dir, name), join(dir, enabled ? base : `${base}.disabled`));
}

export async function removeContent(id, kind, file) {
  const dirName = CONTENT_DIRS[kind] ?? "mods";
  const name = safeFile(file);
  await rm(join(paths.gameDir(assertInstanceId(id)), dirName, name), { force: true });
  const index = await readModIndex(id);
  delete index[`${dirName}/${name.replace(/\.disabled$/, "")}`];
  await writeModIndex(id, index);
}
