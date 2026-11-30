// .neptunepack: Neptune's own modpack file. A zip holding neptune.json (the instance's
// version, loader and a list of Modrinth/CurseForge files to download) plus overrides/ with
// everything that can't be downloaded again: hand-added jars, OptiFine, and config folders.

import AdmZip from "adm-zip";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { CURSEFORGE_KEY } from "./content.js";
import { CONTENT_DIRS, createInstance, deleteInstance, getInstance, listContent, readModIndex, writeModIndex } from "./instances.js";
import { safeJoin } from "./modpacks.js";
import { download, fetchJson, pool, sha1File } from "./net.js";
import { paths } from "./paths.js";

export const PACK_EXT = "neptunepack";
const MANIFEST = "neptune.json";
const FORMAT = 1;
const MR = "https://api.modrinth.com/v2";
const CF = "https://api.curseforge.com/v1";
/** Folders copied as they are, so the pack plays the same (mod settings, scripts). */
const EXTRA_DIRS = ["config", "defaultconfigs", "kubejs", "scripts"];
const DOWNLOADABLE = new Set(["modrinth", "curseforge"]);
const CONTENT_PATH = /^(mods|resourcepacks|shaderpacks)\/[^/\\]+$/;

async function addDir(zip, dir, zipPath) {
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = join(dir, e.name);
    if (e.isDirectory()) await addDir(zip, full, `${zipPath}/${e.name}`);
    else if (e.isFile()) zip.addFile(`${zipPath}/${e.name}`, await readFile(full));
  }
}

/** Writes an instance to `outFile` as a .neptunepack. */
export async function exportNeptunePack(id, outFile) {
  const inst = await getInstance(id);
  const index = await readModIndex(id);
  const gameDir = paths.gameDir(id);
  const zip = new AdmZip();
  const files = [];
  for (const c of await listContent(id)) {
    const dir = CONTENT_DIRS[c.kind];
    const rel = `${dir}/${c.file}`;
    const entry = index[`${dir}/${c.base}`];
    const full = join(gameDir, rel);
    if (!(await stat(full).catch(() => null))?.isFile()) continue;
    if (entry && DOWNLOADABLE.has(entry.source) && entry.versionId) {
      files.push({ path: rel, source: entry.source, projectId: entry.projectId, versionId: entry.versionId, sha1: await sha1File(full), versionName: entry.versionName ?? "", title: entry.title ?? c.base, icon: entry.icon ?? null });
    } else {
      zip.addFile(`overrides/${rel}`, await readFile(full));
    }
  }
  for (const d of EXTRA_DIRS) await addDir(zip, join(gameDir, d), `overrides/${d}`);
  const manifest = {
    format: FORMAT,
    name: inst.name,
    mcVersion: inst.mcVersion,
    loader: inst.loader,
    loaderVersion: inst.loaderVersion,
    memoryMb: inst.memoryMb,
    icon: inst.icon ?? null,
    optifine: inst.optifine ? inst.optifine.edition : null,
    files,
  };
  zip.addFile(MANIFEST, Buffer.from(JSON.stringify(manifest, null, 2)));
  zip.writeZip(outFile);
  return outFile;
}

/** Download links for the listed files: Modrinth by version id, CurseForge by file id. */
async function resolveUrls(files) {
  const urls = new Map();
  const mr = files.filter((f) => f.source === "modrinth");
  for (let i = 0; i < mr.length; i += 100) {
    const ids = mr.slice(i, i + 100).map((f) => f.versionId);
    for (const v of await fetchJson(`${MR}/versions?ids=${encodeURIComponent(JSON.stringify(ids))}`)) {
      urls.set(`modrinth:${v.id}`, (v.files.find((x) => x.primary) ?? v.files[0])?.url);
    }
  }
  const cf = files.filter((f) => f.source === "curseforge");
  for (let i = 0; i < cf.length; i += 100) {
    const { data } = await fetchJson(`${CF}/mods/files`, {
      method: "POST",
      headers: { "x-api-key": CURSEFORGE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ fileIds: cf.slice(i, i + 100).map((f) => Number(f.versionId)) }),
    });
    for (const f of data) urls.set(`curseforge:${f.id}`, f.downloadUrl);
  }
  return urls;
}

/** Reads a .neptunepack's manifest, or null if the zip isn't one. */
export function readManifest(zip) {
  const entry = zip.getEntry(MANIFEST);
  if (!entry) return null;
  const m = JSON.parse(entry.getData().toString("utf8"));
  if (m.format !== FORMAT) throw new Error("This .neptunepack was made by a newer Neptune. Update the launcher to open it.");
  return m;
}

/** Installs a .neptunepack as a new instance. */
export async function installNeptunePack(zip, { memoryMb, onProgress } = {}) {
  const m = readManifest(zip);
  if (!m) throw new Error("That file isn't a Neptune modpack.");
  const inst = await createInstance({ name: m.name, mcVersion: m.mcVersion, loader: m.loader, loaderVersion: m.loaderVersion, memoryMb: m.memoryMb ?? memoryMb, icon: m.icon });
  try {
    const gameDir = paths.gameDir(inst.id);
    const files = (m.files ?? []).filter((f) => DOWNLOADABLE.has(f.source) && CONTENT_PATH.test(f.path));
    onProgress?.({ stage: "Finding mods", done: 0, total: 1 });
    const urls = await resolveUrls(files);
    const index = {};
    const skipped = [];
    await pool(
      files,
      8,
      async (f) => {
        const url = urls.get(`${f.source}:${f.versionId}`);
        if (!url) return skipped.push({ title: f.title, url: null });
        await download(url, safeJoin(gameDir, f.path), { sha1: f.sha1 });
        const base = f.path.replace(/\.disabled$/, "");
        index[base] = { source: f.source, projectId: f.projectId, versionId: f.versionId, versionName: String(f.versionName ?? ""), title: f.title, icon: f.icon };
      },
      (done, total) => onProgress?.({ stage: "Downloading mods", done, total }),
    );
    onProgress?.({ stage: "Copying pack files", done: 0, total: 1 });
    for (const entry of zip.getEntries()) {
      if (entry.isDirectory || !entry.entryName.startsWith("overrides/")) continue;
      const target = safeJoin(gameDir, entry.entryName.slice("overrides/".length));
      zip.extractEntryTo(entry, join(target, ".."), false, true);
    }
    await writeModIndex(inst.id, index);
    if (m.optifine && m.loader === "vanilla") skipped.push({ title: `OptiFine ${m.optifine.replace(/_/g, " ")} (search Discover for OptiFine to add it)`, url: null });
    return { instance: inst, skipped };
  } catch (e) {
    await deleteInstance(inst.id);
    throw e;
  }
}
