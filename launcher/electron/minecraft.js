// Downloads everything a game version needs and assembles the launch command.

import AdmZip from "adm-zip";
import { copyFile, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ensureForgeLike, forgeVersions, loaderVersionId, neoforgeVersions } from "./forge.js";
import { ensureJava } from "./java.js";
import { download, fetchJson, isValid, pool } from "./net.js";
import { paths } from "./paths.js";
import { buildArgs, currentOs, libraryFiles, mergeVersion } from "./versions.js";
import { LAUNCHER_NAME } from "./config.js";

const MANIFEST = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

let manifestCache = null;
async function manifest() {
  manifestCache ??= fetchJson(MANIFEST).catch((e) => {
    manifestCache = null;
    throw e;
  });
  return manifestCache;
}

/** Release versions, newest first. */
export async function listReleases() {
  return (await manifest()).versions.filter((v) => v.type === "release").map((v) => v.id);
}

export const LOADERS = {
  fabric: { label: "Fabric", meta: "https://meta.fabricmc.net/v2" },
  quilt: { label: "Quilt", meta: "https://meta.quiltmc.org/v3" },
  forge: { label: "Forge" },
  neoforge: { label: "NeoForge" },
};

const isForgeLike = (loader) => loader === "forge" || loader === "neoforge";

/** Loader versions available for a game version, newest first (stable ones first for Fabric). */
export async function loaderVersions(loader, mcVersion) {
  const l = LOADERS[loader];
  if (!l) return [];
  if (loader === "forge") return forgeVersions(mcVersion).catch(() => []);
  if (loader === "neoforge") return neoforgeVersions(mcVersion).catch(() => []);
  const list = await fetchJson(`${l.meta}/versions/loader/${encodeURIComponent(mcVersion)}`).catch(() => []);
  return list.map((x) => ({ version: x.loader.version, stable: x.loader.stable ?? !/beta|alpha|pre|rc/i.test(x.loader.version) }));
}

async function vanillaJson(id) {
  const file = join(paths.versions(), id, `${id}.json`);
  const entry = (await manifest()).versions.find((v) => v.id === id);
  if (!entry) throw new Error(`Minecraft ${id} doesn't exist.`);
  await download(entry.url, file, { sha1: entry.sha1 });
  return JSON.parse(await readFile(file, "utf8"));
}

async function loaderJson(loader, mcVersion, loaderVersion) {
  const l = LOADERS[loader];
  const id = `${loader}-${loaderVersion}-${mcVersion}`;
  const file = join(paths.versions(), id, `${id}.json`);
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    const json = await fetchJson(`${l.meta}/versions/loader/${encodeURIComponent(mcVersion)}/${encodeURIComponent(loaderVersion)}/profile/json`);
    await mkdir(join(paths.versions(), id), { recursive: true });
    await writeFile(file, JSON.stringify(json));
    return json;
  }
}

/**
 * Resolves an instance's version, picking the newest stable loader if none is pinned.
 * Forge and NeoForge are installed on first use, which needs Java and the game jar.
 */
export async function resolveVersion(inst, { java, onProgress } = {}) {
  const vanilla = await vanillaJson(inst.mcVersion);
  if (!inst.loader || inst.loader === "vanilla") {
    if (!inst.optifine?.id) return { vanilla, version: vanilla };
    // Written by optifine.js when OptiFine was added.
    const file = join(paths.versions(), inst.optifine.id, `${inst.optifine.id}.json`);
    const profile = await readFile(file, "utf8").then(JSON.parse, () => {
      throw new Error("OptiFine's files are missing. Remove OptiFine from this instance and add it again.");
    });
    return { vanilla, version: mergeVersion(vanilla, profile) };
  }
  let loaderVersion = inst.loaderVersion;
  if (!loaderVersion) {
    const versions = await loaderVersions(inst.loader, inst.mcVersion);
    loaderVersion = (versions.find((v) => v.stable) ?? versions[0])?.version;
    if (!loaderVersion) throw new Error(`${LOADERS[inst.loader].label} doesn't support Minecraft ${inst.mcVersion} yet.`);
  }
  const profile = isForgeLike(inst.loader)
    ? await ensureForgeLike(inst.loader, inst.mcVersion, loaderVersion, java, onProgress)
    : await loaderJson(inst.loader, inst.mcVersion, loaderVersion);
  return { vanilla, version: mergeVersion(vanilla, profile), loaderVersion };
}

async function ensureAssets(version, gameDir, onProgress) {
  const idx = version.assetIndex;
  const indexFile = join(paths.assets(), "indexes", `${idx.id}.json`);
  await download(idx.url, indexFile, { sha1: idx.sha1, size: idx.size });
  const index = JSON.parse(await readFile(indexFile, "utf8"));
  const objects = Object.entries(index.objects);
  await pool(
    objects,
    16,
    async ([, o]) => {
      const sub = `${o.hash.slice(0, 2)}/${o.hash}`;
      await download(`https://resources.download.minecraft.net/${sub}`, join(paths.assets(), "objects", sub), { sha1: o.hash, size: o.size });
    },
    (done, total) => onProgress?.({ stage: "Game assets", done, total }),
  );
  // Very old versions read assets from plain file paths instead of the hashed store.
  if (index.virtual || index.map_to_resources) {
    const base = index.map_to_resources ? join(gameDir, "resources") : join(paths.assets(), "virtual", idx.id);
    for (const [name, o] of objects) {
      const target = join(base, name);
      if (await isValid(target, o.hash, o.size)) continue;
      await mkdir(join(target, ".."), { recursive: true });
      await copyFile(join(paths.assets(), "objects", o.hash.slice(0, 2), o.hash), target);
    }
    return base;
  }
  return paths.assets();
}

function extractNatives(jarPath, dest, exclude) {
  const zip = new AdmZip(jarPath);
  for (const e of zip.getEntries()) {
    if (e.isDirectory || exclude.some((x) => e.entryName.startsWith(x))) continue;
    zip.extractEntryTo(e, dest, false, true);
  }
}

/** The vanilla version file, game jar and Java for a game version, downloaded if needed. */
export async function ensureClient(mcVersion, onProgress) {
  onProgress?.({ stage: "Checking version", done: 0, total: 1 });
  const json = await vanillaJson(mcVersion);
  const java = await ensureJava(json.javaVersion?.component ?? "jre-legacy", onProgress);
  const jar = join(paths.versions(), json.id, `${json.id}.jar`);
  const client = json.downloads.client;
  await download(client.url, jar, { sha1: client.sha1, size: client.size });
  return { json, jar, java };
}

/**
 * Makes sure every file is present and returns how to start the game.
 * `session` is the signed-in account ({ name, uuid, accessToken, xuid }).
 */
export async function prepareLaunch(inst, session, { memoryMb = 4096, onProgress } = {}) {
  const gameDir = paths.gameDir(inst.id);
  await mkdir(gameDir, { recursive: true });

  const { json: base, jar: vanillaJar, java } = await ensureClient(inst.mcVersion, onProgress);
  const client = base.downloads.client;

  const { vanilla, version, loaderVersion } = await resolveVersion(inst, { java, onProgress });

  // Forge/NeoForge expect the game jar to be named after their version (their JVM
  // arguments tell the module system to ignore "<version>.jar"), as the official launcher does.
  let clientJar = vanillaJar;
  if (isForgeLike(inst.loader)) {
    const id = loaderVersionId(inst.loader, inst.mcVersion, loaderVersion);
    clientJar = join(paths.versions(), id, `${id}.jar`);
    if (!(await isValid(clientJar, client.sha1, client.size))) await copyFile(vanillaJar, clientJar);
  }

  const os = currentOs();
  const libs = libraryFiles(version, os);
  await pool(
    libs,
    8,
    async (f) => {
      const target = join(paths.libraries(), f.path);
      if (f.url) return download(f.url, target, { sha1: f.sha1, size: f.size });
      // Generated by the Forge/NeoForge installer, so it has to exist already.
      if (!(await stat(target).catch(() => null))) throw new Error(`A ${inst.loader} file is missing (${f.path.split("/").pop()}). Delete the instance's loader version and try again.`);
    },
    (done, total) => onProgress?.({ stage: "Libraries", done, total }),
  );

  const nativesDir = paths.natives(inst.id);
  await rm(nativesDir, { recursive: true, force: true });
  await mkdir(nativesDir, { recursive: true });
  for (const f of libs.filter((l) => l.natives)) extractNatives(join(paths.libraries(), f.path), nativesDir, f.exclude);

  const assetsRoot = await ensureAssets(version, gameDir, onProgress);

  const loggingArgs = [];
  const logging = version.logging?.client;
  if (logging?.file) {
    const cfg = join(paths.assets(), "log_configs", logging.file.id);
    await download(logging.file.url, cfg, { sha1: logging.file.sha1, size: logging.file.size });
    loggingArgs.push(logging.argument.replace("${path}", cfg));
  }

  const sep = process.platform === "win32" ? ";" : ":";
  const classpath = [...libs.filter((l) => l.classpath).map((l) => join(paths.libraries(), l.path)), clientJar].join(sep);

  const vars = {
    auth_player_name: session.name,
    auth_uuid: session.uuid,
    auth_access_token: session.accessToken,
    auth_xuid: session.xuid ?? "",
    auth_session: session.accessToken,
    clientid: "",
    user_type: session.userType ?? "msa",
    user_properties: "{}",
    version_name: version.id,
    version_type: version.type ?? "release",
    game_directory: gameDir,
    assets_root: assetsRoot,
    game_assets: assetsRoot,
    assets_index_name: version.assetIndex.id,
    natives_directory: nativesDir,
    launcher_name: LAUNCHER_NAME,
    launcher_version: "0.1.0",
    classpath,
    classpath_separator: sep,
    library_directory: paths.libraries(),
    loggingArgs,
  };
  const args = buildArgs(version, vars, { os, memoryMb });
  onProgress?.({ stage: "Starting", done: 1, total: 1 });
  return { java, args, gameDir, loaderVersion };
}
