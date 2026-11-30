// Installs modpacks as new instances: Modrinth's .mrpack format and CurseForge's zip format.

import AdmZip from "adm-zip";
import { mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, normalize, sep } from "node:path";
import { CURSEFORGE_KEY } from "./content.js";
import { createInstance, deleteInstance, readModIndex, writeModIndex } from "./instances.js";
import { download, fetchJson, pool } from "./net.js";
import { installNeptunePack, readManifest } from "./neptunepack.js";
import { paths } from "./paths.js";

const MR = "https://api.modrinth.com/v2";
const CF = "https://api.curseforge.com/v1";
const cf = (path, init) => fetchJson(`${CF}${path}`, { ...init, headers: { "x-api-key": CURSEFORGE_KEY, "Content-Type": "application/json", ...init?.headers } });

/** Keeps pack-provided paths inside the instance folder (no "../" or absolute paths). */
export function safeJoin(root, rel) {
  const clean = normalize(String(rel)).replace(/^([/\\])+/, "");
  if (!clean || clean.startsWith("..") || /^[a-zA-Z]:/.test(clean)) throw new Error(`Unsafe path in modpack: ${rel}`);
  const full = join(root, clean);
  if (!full.startsWith(root + sep) && full !== root) throw new Error(`Unsafe path in modpack: ${rel}`);
  return full;
}

/** Modrinth's dependency keys → our loader names. */
export function loaderFromMrpack(deps) {
  if (deps["fabric-loader"]) return { loader: "fabric", loaderVersion: deps["fabric-loader"] };
  if (deps["quilt-loader"]) return { loader: "quilt", loaderVersion: deps["quilt-loader"] };
  if (deps.neoforge) return { loader: "neoforge", loaderVersion: deps.neoforge };
  if (deps.forge) return { loader: "forge", loaderVersion: deps.forge };
  return { loader: "vanilla", loaderVersion: null };
}

/** CurseForge's "forge-47.2.0" style ids → our loader names. */
export function loaderFromCurseForge(modLoaders) {
  const primary = modLoaders?.find((l) => l.primary) ?? modLoaders?.[0];
  if (!primary) return { loader: "vanilla", loaderVersion: null };
  const [kind, ...rest] = primary.id.split("-");
  const version = rest.join("-");
  const map = { forge: "forge", neoforge: "neoforge", fabric: "fabric", quilt: "quilt" };
  if (!map[kind]) throw new Error(`This modpack needs ${kind}, which Neptune doesn't support yet.`);
  return { loader: map[kind], loaderVersion: version || null };
}

function extractOverrides(zip, gameDir, prefixes) {
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const prefix = prefixes.find((p) => entry.entryName.startsWith(`${p}/`));
    if (!prefix) continue;
    const target = safeJoin(gameDir, entry.entryName.slice(prefix.length + 1));
    zip.extractEntryTo(entry, dirname(target), false, true);
  }
}

async function readPackFile(source, onProgress) {
  if (source.file) return readFile(source.file);
  const tmp = join(tmpdir(), "neptune-packs", `${Date.now()}-${source.fileName ?? "pack.zip"}`.replace(/[^\w.-]/g, "_"));
  await mkdir(dirname(tmp), { recursive: true });
  onProgress?.({ stage: "Downloading modpack", done: 0, total: 1 });
  await download(source.url, tmp, { sha1: source.sha1 });
  const buf = await readFile(tmp);
  await rm(tmp, { force: true });
  return buf;
}

/** Fills the mod index from Modrinth's hash lookup so the content list shows names and icons. */
async function indexModrinthFiles(instId, entries) {
  if (!entries.length) return;
  const versions = await fetchJson(`${MR}/version_files`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ hashes: entries.map((e) => e.sha1), algorithm: "sha1" }),
  }).catch(() => ({}));
  const projectIds = [...new Set(Object.values(versions).map((v) => v.project_id))];
  const projects = projectIds.length
    ? await fetchJson(`${MR}/projects?ids=${encodeURIComponent(JSON.stringify(projectIds))}`).catch(() => [])
    : [];
  const byId = new Map(projects.map((p) => [p.id, p]));
  const index = await readModIndex(instId);
  for (const e of entries) {
    const v = versions[e.sha1];
    if (!v) continue;
    const p = byId.get(v.project_id);
    index[e.path] = { source: "modrinth", projectId: v.project_id, versionId: v.id, versionName: v.version_number, title: p?.title ?? e.path.split("/").pop(), icon: p?.icon_url ?? null, author: null };
  }
  await writeModIndex(instId, index);
}

/**
 * Installs a Modrinth modpack (.mrpack) as a new instance.
 * `source` is { url, sha1, fileName } for a download or { file } for a local .mrpack.
 */
export async function installMrpack(source, { name, icon, pack, memoryMb, onProgress } = {}) {
  const zip = new AdmZip(await readPackFile(source, onProgress));
  const indexEntry = zip.getEntry("modrinth.index.json");
  if (!indexEntry) throw new Error("That file isn't a Modrinth modpack (no modrinth.index.json).");
  const index = JSON.parse(indexEntry.getData().toString("utf8"));
  if (index.game !== "minecraft") throw new Error("That modpack isn't for Minecraft.");
  const mc = index.dependencies?.minecraft;
  if (!mc) throw new Error("The modpack doesn't say which Minecraft version it needs.");
  const { loader, loaderVersion } = loaderFromMrpack(index.dependencies);

  const inst = await createInstance({ name: (name || index.name || "Modpack").slice(0, 60), mcVersion: mc, loader, loaderVersion, memoryMb, icon, pack });
  try {
    const gameDir = paths.gameDir(inst.id);
    const files = (index.files ?? []).filter((f) => f.env?.client !== "unsupported");
    await pool(
      files,
      8,
      async (f) => {
        const url = f.downloads?.find((u) => u.startsWith("https://"));
        if (!url) throw new Error(`No download for ${f.path}`);
        await download(url, safeJoin(gameDir, f.path), { sha1: f.hashes?.sha1, size: f.fileSize });
      },
      (done, total) => onProgress?.({ stage: "Downloading mods", done, total }),
    );
    onProgress?.({ stage: "Copying pack files", done: 0, total: 1 });
    extractOverrides(zip, gameDir, ["overrides", "client-overrides"]);
    await indexModrinthFiles(
      inst.id,
      files.filter((f) => f.hashes?.sha1 && /^(mods|resourcepacks|shaderpacks)\//.test(f.path)).map((f) => ({ path: f.path, sha1: f.hashes.sha1 })),
    );
    return { instance: inst, skipped: [] };
  } catch (e) {
    await deleteInstance(inst.id);
    throw e;
  }
}

const CF_CLASS_DIR = { 6: "mods", 12: "resourcepacks", 6552: "shaderpacks" };

/** Installs a CurseForge modpack zip as a new instance. Some authors block third-party downloads; those are reported back. */
export async function installCurseForgePack(source, { name, icon, pack, memoryMb, onProgress } = {}) {
  const zip = new AdmZip(await readPackFile(source, onProgress));
  const manifestEntry = zip.getEntry("manifest.json");
  if (!manifestEntry) throw new Error("That file isn't a CurseForge modpack (no manifest.json).");
  const manifest = JSON.parse(manifestEntry.getData().toString("utf8"));
  const mc = manifest.minecraft?.version;
  if (!mc) throw new Error("The modpack doesn't say which Minecraft version it needs.");
  const { loader, loaderVersion } = loaderFromCurseForge(manifest.minecraft.modLoaders);

  const inst = await createInstance({ name: (name || manifest.name || "Modpack").slice(0, 60), mcVersion: mc, loader, loaderVersion, memoryMb, icon, pack });
  try {
    const gameDir = paths.gameDir(inst.id);
    const wanted = (manifest.files ?? []).filter((f) => f.required !== false);
    onProgress?.({ stage: "Finding mods", done: 0, total: 1 });
    const fileInfo = [];
    for (let i = 0; i < wanted.length; i += 100) {
      const { data } = await cf("/mods/files", { method: "POST", body: JSON.stringify({ fileIds: wanted.slice(i, i + 100).map((f) => f.fileID) }) });
      fileInfo.push(...data);
    }
    const modIds = [...new Set(fileInfo.map((f) => f.modId))];
    const mods = [];
    for (let i = 0; i < modIds.length; i += 100) {
      const { data } = await cf("/mods", { method: "POST", body: JSON.stringify({ modIds: modIds.slice(i, i + 100) }) });
      mods.push(...data);
    }
    const modById = new Map(mods.map((m) => [m.id, m]));
    const skipped = [];
    const index = {};
    const downloadable = [];
    for (const f of fileInfo) {
      const m = modById.get(f.modId);
      const dir = CF_CLASS_DIR[m?.classId] ?? "mods";
      if (!f.downloadUrl) {
        skipped.push({ title: m?.name ?? f.fileName, url: m ? `${m.links.websiteUrl}/files/${f.id}` : null });
        continue;
      }
      downloadable.push({ f, m, dir });
    }
    await pool(
      downloadable,
      8,
      async ({ f, m, dir }) => {
        const fileName = f.fileName.split(/[\\/]/).pop();
        await download(f.downloadUrl, safeJoin(gameDir, `${dir}/${fileName}`), { sha1: f.hashes?.find((h) => h.algo === 1)?.value });
        index[`${dir}/${fileName}`] = { source: "curseforge", projectId: String(f.modId), versionId: String(f.id), versionName: f.displayName, title: m?.name ?? fileName, icon: m?.logo?.thumbnailUrl ?? null };
      },
      (done, total) => onProgress?.({ stage: "Downloading mods", done, total }),
    );
    onProgress?.({ stage: "Copying pack files", done: 0, total: 1 });
    extractOverrides(zip, gameDir, [manifest.overrides || "overrides"]);
    await writeModIndex(inst.id, index);
    return { instance: inst, skipped };
  } catch (e) {
    await deleteInstance(inst.id);
    throw e;
  }
}

/** Installs a modpack from a project page: picks the newest release version for its source. */
export async function installModpackProject({ source, projectId, versionId }, opts = {}) {
  if (source === "modrinth") {
    const [project, versions] = await Promise.all([
      fetchJson(`${MR}/project/${encodeURIComponent(projectId)}`),
      fetchJson(`${MR}/project/${encodeURIComponent(projectId)}/version`),
    ]);
    const v = versionId ? versions.find((x) => x.id === versionId) : (versions.find((x) => x.version_type === "release") ?? versions[0]);
    if (!v) throw new Error("This modpack has no versions yet.");
    const file = v.files.find((f) => f.primary) ?? v.files[0];
    return installMrpack(
      { url: file.url, sha1: file.hashes?.sha1, fileName: file.filename },
      { ...opts, name: project.title, icon: project.icon_url ?? undefined, pack: { source, projectId: project.id, versionId: v.id, versionName: v.version_number } },
    );
  }
  if (source === "curseforge") {
    const { data: mod } = await cf(`/mods/${encodeURIComponent(projectId)}`);
    const { data: files } = await cf(`/mods/${encodeURIComponent(projectId)}/files?pageSize=50`);
    files.sort((a, b) => new Date(b.fileDate) - new Date(a.fileDate));
    const f = versionId ? files.find((x) => String(x.id) === String(versionId)) : (files.find((x) => x.releaseType === 1) ?? files[0]);
    if (!f) throw new Error("This modpack has no files yet.");
    if (!f.downloadUrl) throw Object.assign(new Error(`${mod.name}'s author only allows downloads on the CurseForge website.`), { url: `${mod.links.websiteUrl}/files/${f.id}` });
    return installCurseForgePack(
      { url: f.downloadUrl, sha1: f.hashes?.find((h) => h.algo === 1)?.value, fileName: f.fileName },
      { ...opts, name: mod.name, icon: mod.logo?.thumbnailUrl ?? undefined, pack: { source, projectId: String(mod.id), versionId: String(f.id), versionName: f.displayName } },
    );
  }
  throw new Error("Modpacks can be installed from Modrinth or CurseForge.");
}

/** A local .neptunepack, .mrpack or CurseForge .zip the user picked. */
export async function importModpackFile(file, opts = {}) {
  const zip = new AdmZip(await readFile(file));
  if (readManifest(zip)) return installNeptunePack(zip, opts);
  if (zip.getEntry("modrinth.index.json")) return installMrpack({ file }, opts);
  if (zip.getEntry("manifest.json")) return installCurseForgePack({ file }, opts);
  throw new Error("That file isn't a Modrinth (.mrpack) or CurseForge modpack.");
}

