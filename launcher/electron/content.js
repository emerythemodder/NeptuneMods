// Installs mods, resource packs and shaders into an instance from Neptune, Modrinth or
// CurseForge, picking the newest file that matches the instance's game version and loader,
// and pulling in required dependencies.

import { rm } from "node:fs/promises";
import { join } from "node:path";
import { NEPTUNE_SITE } from "./config.js";
import { CONTENT_DIRS, readModIndex, writeModIndex } from "./instances.js";
import { download, fetchJson } from "./net.js";
import { paths } from "./paths.js";

// The site ships the same key; set NEPTUNE_CURSEFORGE_API_KEY to use your own.
export const CURSEFORGE_KEY = process.env.NEPTUNE_CURSEFORGE_API_KEY || "$2a$10$bL4bIL5pUWqfcO7KQtnMReakwtfHbNKh6v1uTpKlzhwoueEJQnPnm";
const MR = "https://api.modrinth.com/v2";
const CF = "https://api.curseforge.com/v1";
const cf = (path) => fetchJson(`${CF}${path}`, { headers: { "x-api-key": CURSEFORGE_KEY } });

const CF_LOADER = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };

/** Quilt runs Fabric mods too, so it accepts both. */
const acceptedLoaders = (loader) => (loader === "quilt" ? ["quilt", "fabric"] : loader === "vanilla" ? [] : [loader]);

export class InstallError extends Error {
  constructor(message, url) {
    super(message);
    this.url = url;
  }
}

async function modrinthFile(projectId, inst, kind) {
  const q = new URLSearchParams({ game_versions: JSON.stringify([inst.mcVersion]) });
  if (kind === "mod") q.set("loaders", JSON.stringify(acceptedLoaders(inst.loader)));
  const versions = await fetchJson(`${MR}/project/${encodeURIComponent(projectId)}/version?${q}`);
  const v = versions.find((x) => x.version_type === "release") ?? versions[0];
  if (!v) return null;
  const f = v.files.find((x) => x.primary) ?? v.files[0];
  const project = await fetchJson(`${MR}/project/${encodeURIComponent(projectId)}`);
  return {
    url: f.url,
    fileName: f.filename,
    sha1: f.hashes?.sha1,
    versionId: v.id,
    versionName: v.version_number,
    title: project.title,
    icon: project.icon_url ?? null,
    deps: v.dependencies.filter((d) => d.dependency_type === "required" && d.project_id).map((d) => d.project_id),
  };
}

async function curseforgeFile(projectId, inst, kind) {
  const q = new URLSearchParams({ gameVersion: inst.mcVersion, pageSize: "50" });
  const loaderIds = kind === "mod" ? acceptedLoaders(inst.loader).map((l) => CF_LOADER[l]) : [undefined];
  let files = [];
  for (const id of loaderIds) {
    if (id) q.set("modLoaderType", String(id));
    files = (await cf(`/mods/${encodeURIComponent(projectId)}/files?${q}`)).data;
    if (files.length) break;
  }
  files.sort((a, b) => new Date(b.fileDate) - new Date(a.fileDate));
  const f = files.find((x) => x.releaseType === 1) ?? files[0];
  if (!f) return null;
  const { data: mod } = await cf(`/mods/${encodeURIComponent(projectId)}`);
  if (!f.downloadUrl) {
    throw new InstallError(`${mod.name}'s author only allows downloads on the CurseForge website.`, `${mod.links.websiteUrl}/files/${f.id}`);
  }
  return {
    url: f.downloadUrl,
    fileName: f.fileName,
    sha1: f.hashes?.find((h) => h.algo === 1)?.value,
    versionId: String(f.id),
    versionName: f.displayName,
    title: mod.name,
    icon: mod.logo?.thumbnailUrl ?? null,
    deps: (f.dependencies ?? []).filter((d) => d.relationType === 3).map((d) => String(d.modId)),
  };
}

let registry = null;
async function neptuneFile(slug, inst) {
  registry ??= fetchJson(`${NEPTUNE_SITE}/registry.json`).catch((e) => {
    registry = null;
    throw e;
  });
  const p = (await registry).projects.find((x) => x.slug === slug);
  if (!p) return null;
  if (p.loaders.length && !acceptedLoaders(inst.loader).some((l) => p.loaders.includes(l)) && p.type === "mods") return null;
  const v = p.versions.find((x) => x.downloadUrl && (!x.gameVersions?.length || x.gameVersions.includes(inst.mcVersion)));
  if (!v) return null;
  return { url: v.downloadUrl, fileName: v.fileName, versionId: v.id, versionName: v.tag, title: p.title, icon: p.icon, deps: [] };
}

const RESOLVERS = { modrinth: modrinthFile, curseforge: curseforgeFile, neptune: neptuneFile };

function safeName(name) {
  const base = String(name).split(/[\\/]/).pop();
  if (!base || base.startsWith(".")) throw new Error("Bad file name from the server");
  return base;
}

/** Installs a project (and its required dependencies) into an instance. */
export async function installContent(inst, { source, projectId, kind = "mod" }) {
  const resolve = RESOLVERS[source];
  if (!resolve) throw new Error("Unknown source");
  if (!CONTENT_DIRS[kind]) throw new Error("Unknown content type");
  if (kind === "mod" && inst.loader === "vanilla") {
    throw new InstallError("Mods need a mod loader. Create a Fabric, Quilt, Forge or NeoForge instance to install mods.");
  }
  const dirName = CONTENT_DIRS[kind];
  const index = await readModIndex(inst.id);
  const installed = [];
  const seen = new Set();

  async function one(pid, isDep) {
    const key = `${source}:${pid}`;
    if (seen.has(key)) return;
    seen.add(key);
    const already = Object.entries(index).find(([, v]) => v.source === source && v.projectId === pid);
    if (isDep && already) return;
    const file = await resolve(pid, inst, kind);
    if (!file) {
      if (isDep) return;
      throw new InstallError(`No version for Minecraft ${inst.mcVersion}${kind === "mod" ? ` with ${inst.loader}` : ""} yet.`);
    }
    // Replace an older version of the same project.
    if (already) await rm(join(paths.gameDir(inst.id), already[0]), { force: true });
    if (already) delete index[already[0]];
    const name = safeName(file.fileName);
    await download(file.url, join(paths.gameDir(inst.id), dirName, name), { sha1: file.sha1 });
    index[`${dirName}/${name}`] = { source, projectId: pid, versionId: file.versionId, versionName: file.versionName, title: file.title, icon: file.icon };
    installed.push({ title: file.title, file: name, dependency: isDep });
    for (const d of file.deps) await one(d, true);
  }

  await one(String(projectId), false);
  await writeModIndex(inst.id, index);
  return { installed };
}

/** Downloads a Bedrock add-on so it can be opened with Minecraft for Windows. */
export async function fetchBedrockFile({ source, projectId }, tempDir) {
  let file;
  if (source === "curseforge") {
    const { data } = await cf(`/mods/${encodeURIComponent(projectId)}/files?pageSize=20`);
    const f = data.sort((a, b) => new Date(b.fileDate) - new Date(a.fileDate)).find((x) => x.downloadUrl);
    if (!f) throw new InstallError("This add-on can only be downloaded from the CurseForge website.");
    file = { url: f.downloadUrl, fileName: f.fileName, sha1: f.hashes?.find((h) => h.algo === 1)?.value };
  } else if (source === "neptune") {
    registry ??= fetchJson(`${NEPTUNE_SITE}/registry.json`);
    const p = (await registry).projects.find((x) => x.slug === projectId);
    const v = p?.versions.find((x) => x.downloadUrl);
    if (!v) throw new InstallError("This add-on has no downloadable release yet.");
    file = { url: v.downloadUrl, fileName: v.fileName };
  } else {
    throw new InstallError("Modrinth doesn't host Bedrock content.");
  }
  const name = safeName(file.fileName);
  if (!/\.(mcaddon|mcpack|mcworld|mctemplate)$/i.test(name)) throw new InstallError("That file isn't a Bedrock add-on.");
  const target = join(tempDir, name);
  await download(file.url, target, { sha1: file.sha1 });
  return target;
}
