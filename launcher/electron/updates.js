// Finds updates for an instance's content. Modrinth files are matched by hash (which also
// identifies jars the user added by hand); CurseForge files by the project they came from.

import { join } from "node:path";
import { CURSEFORGE_KEY, installContent } from "./content.js";
import { CONTENT_DIRS, listContent, readModIndex, writeModIndex } from "./instances.js";
import { fetchJson, sha1File } from "./net.js";
import { paths } from "./paths.js";

const MR = "https://api.modrinth.com/v2";
const CF = "https://api.curseforge.com/v1";
const CF_LOADER = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };

const loadersFor = (inst, kind) => (kind !== "mod" ? [] : inst.loader === "quilt" ? ["quilt", "fabric"] : inst.loader === "vanilla" ? [] : [inst.loader]);

/**
 * Returns { [file]: { source, projectId, versionName } } for every file with a newer
 * compatible version. Also fills in names and icons for files Modrinth recognises.
 */
export async function checkUpdates(inst) {
  const content = await listContent(inst.id);
  const index = await readModIndex(inst.id);
  const updates = {};

  // Hash every file so Modrinth can tell us what it is and what's newer.
  const hashed = [];
  for (const c of content) {
    const dir = CONTENT_DIRS[c.kind];
    const sha1 = await sha1File(join(paths.gameDir(inst.id), dir, c.file)).catch(() => null);
    if (sha1) hashed.push({ ...c, key: `${dir}/${c.base}`, sha1 });
  }
  const notCurseForge = hashed.filter((h) => index[h.key]?.source !== "curseforge");

  if (notCurseForge.length) {
    const post = (path, body) =>
      fetchJson(`${MR}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => ({}));
    const current = await post("/version_files", { hashes: notCurseForge.map((h) => h.sha1), algorithm: "sha1" });

    // Name the files we didn't install ourselves.
    const unknown = notCurseForge.filter((h) => !index[h.key] && current[h.sha1]);
    if (unknown.length) {
      const ids = [...new Set(unknown.map((h) => current[h.sha1].project_id))];
      const projects = await fetchJson(`${MR}/projects?ids=${encodeURIComponent(JSON.stringify(ids))}`).catch(() => []);
      const byId = new Map(projects.map((p) => [p.id, p]));
      for (const h of unknown) {
        const v = current[h.sha1];
        const p = byId.get(v.project_id);
        index[h.key] = { source: "modrinth", projectId: v.project_id, versionId: v.id, versionName: v.version_number, title: p?.title ?? h.base, icon: p?.icon_url ?? null };
      }
      await writeModIndex(inst.id, index);
    }

    // Ask for the newest version per kind, since loaders only apply to mods.
    for (const kind of ["mod", "resourcepack", "shader"]) {
      const group = notCurseForge.filter((h) => h.kind === kind && current[h.sha1]);
      if (!group.length) continue;
      const latest = await post("/version_files/update", {
        hashes: group.map((h) => h.sha1),
        algorithm: "sha1",
        loaders: loadersFor(inst, kind),
        game_versions: [inst.mcVersion],
      });
      for (const h of group) {
        const v = latest[h.sha1];
        if (v && v.id !== current[h.sha1].id) updates[h.file] = { source: "modrinth", projectId: v.project_id, kind, versionName: v.version_number };
      }
    }
  }

  for (const h of hashed.filter((x) => index[x.key]?.source === "curseforge")) {
    const entry = index[h.key];
    const q = new URLSearchParams({ gameVersion: inst.mcVersion, pageSize: "20" });
    const loader = loadersFor(inst, h.kind)[0];
    if (loader && CF_LOADER[loader]) q.set("modLoaderType", String(CF_LOADER[loader]));
    const res = await fetchJson(`${CF}/mods/${entry.projectId}/files?${q}`, { headers: { "x-api-key": CURSEFORGE_KEY } }).catch(() => null);
    const files = (res?.data ?? []).sort((a, b) => new Date(b.fileDate) - new Date(a.fileDate));
    const newest = files.find((f) => f.releaseType === 1) ?? files[0];
    if (newest && String(newest.id) !== entry.versionId && newest.downloadUrl) {
      updates[h.file] = { source: "curseforge", projectId: entry.projectId, kind: h.kind, versionName: newest.displayName };
    }
  }
  return updates;
}

/** Installing the project again replaces the old file with the newest compatible one. */
export function applyUpdate(inst, update) {
  return installContent(inst, { source: update.source, projectId: update.projectId, kind: update.kind });
}
