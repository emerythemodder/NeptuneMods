// OptiFine. It isn't on Modrinth or CurseForge and its author doesn't allow re-hosting, so
// players download it from optifine.net's own download page (main.js opens that page in a
// window and catches the file). Installing then does what OptiFine's own installer does.

import AdmZip from "adm-zip";
import { spawn } from "node:child_process";
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { installContent } from "./content.js";
import { readModIndex, setOptifine, writeModIndex } from "./instances.js";
import { ensureClient } from "./minecraft.js";
import { paths } from "./paths.js";

const SITE = "https://optifine.net";
/** OptiFabric lets OptiFine run on Fabric. It's only on CurseForge. */
const OPTIFABRIC_CURSEFORGE = "322385";

const FILE = /^(preview_)?OptiFine_(\d+(?:\.\d+)+)_(HD_U_[A-Z]\d+(?:_pre\d+)?)\.jar$/i;

/** "OptiFine_1.20.1_HD_U_I6.jar" → { mc: "1.20.1", edition: "HD_U_I6", preview: false }. */
export function parseOptifineFile(name) {
  const m = FILE.exec(String(name ?? ""));
  return m ? { file: m[0], mc: m[2], edition: m[3], preview: Boolean(m[1]) } : null;
}

/** "HD_U_K2_pre5" → "HD U K2 pre5", the way optifine.net writes it. */
export const editionLabel = (edition) => edition.replace(/_/g, " ");

/** The download page for one file (optifine.net's own mirror page). */
export const downloadPage = (file) => `${SITE}/adloadx?f=${encodeURIComponent(file)}`;

/** Every version listed on optifine.net/downloads, newest first. */
export function parseDownloadsPage(html) {
  const out = [];
  for (const row of html.split(/<tr class='downloadLine/).slice(1)) {
    const file = row.match(/adloadx\?f=([^"'&]+)/)?.[1];
    const info = parseOptifineFile(file);
    if (!info) continue;
    const forge = row.match(/class='colForge'>([^<]*)</)?.[1]?.trim() ?? "";
    out.push({
      ...info,
      name: `OptiFine ${editionLabel(info.edition)}`,
      forge: /N\/A/i.test(forge) ? null : forge.replace(/^Forge\s*/i, "") || null,
      date: row.match(/class='colDate'>([^<]*)</)?.[1]?.trim() ?? "",
    });
  }
  const seen = new Set();
  return out.filter((v) => (seen.has(v.file) ? false : seen.add(v.file)));
}

let pageCache = null;
export async function listOptifine(mc) {
  pageCache ??= fetch(`${SITE}/downloads`)
    .then((r) => {
      if (!r.ok) throw new Error(`optifine.net answered ${r.status}`);
      return r.text();
    })
    .then(parseDownloadsPage)
    .catch((e) => {
      pageCache = null;
      throw new Error(`Couldn't load OptiFine versions: ${e.message}`);
    });
  return (await pageCache).filter((v) => v.mc === mc);
}

/** Reads the version from inside the jar, so a renamed download still works. */
export function readJarVersion(zip) {
  for (const entry of ["net/optifine/Config.class", "notch/net/optifine/Config.class", "Config.class"]) {
    const e = zip.getEntry(entry);
    const m = e && e.getData().toString("latin1").match(/OptiFine_(\d+(?:\.\d+)+)_(HD_U_[A-Z]\d+(?:_pre\d+)?)/);
    if (m) return { mc: m[1], edition: m[2] };
  }
  return null;
}

function runJava(java, args) {
  // javaw has no console; use java so errors can be read.
  const cli = java.replace(/javaw\.exe$/i, "java.exe");
  return new Promise((resolve, reject) => {
    const out = [];
    const child = spawn(cli, args, { windowsHide: true });
    const collect = (d) => out.push(...d.toString().split(/\r?\n/).filter(Boolean));
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`OptiFine's patcher failed: ${out.slice(-4).join(" | ") || `exit code ${code}`}`))));
  });
}

/** A library entry for a file we made ourselves (empty url, like Forge's generated files). */
const localLib = (name, path) => ({ name, downloads: { artifact: { path, url: "" } } });

/**
 * Vanilla: patch the game jar into an OptiFine library and write a version that starts the
 * game through LaunchWrapper with OptiFine's tweaker, exactly like OptiFine's installer.
 */
async function installVanilla(inst, zip, jarPath, version, onProgress) {
  const { json, jar, java } = await ensureClient(inst.mcVersion, onProgress);
  const ofVersion = `${version.mc}_${version.edition}`;
  const ofPath = `optifine/OptiFine/${ofVersion}/OptiFine-${ofVersion}.jar`;
  const ofFile = join(paths.libraries(), ofPath);
  await mkdir(join(ofFile, ".."), { recursive: true });

  onProgress?.({ stage: "Installing OptiFine", done: 0, total: 1 });
  if (zip.getEntry("optifine/Patcher.class")) await runJava(java, ["-cp", jarPath, "optifine.Patcher", jar, jarPath, ofFile]);
  else await copyFile(jarPath, ofFile);

  const libraries = [localLib(`optifine:OptiFine:${ofVersion}`, ofPath)];
  const lwVersion = zip.getEntry("launchwrapper-of.txt")?.getData().toString("utf8").trim();
  if (lwVersion) {
    if (!/^[\d.]+$/.test(lwVersion)) throw new Error(`Unexpected LaunchWrapper version "${lwVersion}" in this OptiFine.`);
    const lwPath = `optifine/launchwrapper-of/${lwVersion}/launchwrapper-of-${lwVersion}.jar`;
    const lwJar = zip.getEntry(`launchwrapper-of-${lwVersion}.jar`);
    if (!lwJar) throw new Error("This OptiFine jar is missing its LaunchWrapper.");
    await mkdir(join(paths.libraries(), lwPath, ".."), { recursive: true });
    await writeFile(join(paths.libraries(), lwPath), lwJar.getData());
    libraries.push(localLib(`optifine:launchwrapper-of:${lwVersion}`, lwPath));
  } else {
    libraries.push({ name: "net.minecraft:launchwrapper:1.12" });
  }

  const id = `${inst.mcVersion}-OptiFine_${version.edition}`;
  const profile = {
    id,
    inheritsFrom: inst.mcVersion,
    mainClass: "net.minecraft.launchwrapper.Launch",
    libraries,
    ...(json.arguments
      ? { arguments: { game: ["--tweakClass", "optifine.OptiFineTweaker"] } }
      : { minecraftArguments: `${json.minecraftArguments} --tweakClass optifine.OptiFineTweaker` }),
  };
  await mkdir(join(paths.versions(), id), { recursive: true });
  await writeFile(join(paths.versions(), id, `${id}.json`), JSON.stringify(profile, null, 2));
  return setOptifine(inst.id, { id, edition: version.edition, preview: /pre/i.test(version.edition) });
}

/** Forge loads OptiFine as a mod; Fabric and Quilt need OptiFabric next to it. */
async function installAsMod(inst, jarPath, version, fileName) {
  const name = basename(fileName).replace(/[^\w.-]/g, "_");
  const target = `mods/${name}`;
  await mkdir(join(paths.gameDir(inst.id), "mods"), { recursive: true });
  await copyFile(jarPath, join(paths.gameDir(inst.id), target));
  const index = await readModIndex(inst.id);
  index[target] = { source: "optifine", projectId: "optifine", versionId: version.edition, versionName: editionLabel(version.edition), title: "OptiFine", icon: null };
  await writeModIndex(inst.id, index);
  if (inst.loader === "fabric" || inst.loader === "quilt") {
    try {
      await installContent(inst, { source: "curseforge", projectId: OPTIFABRIC_CURSEFORGE, kind: "mod" });
    } catch (e) {
      await rm(join(paths.gameDir(inst.id), target), { force: true });
      delete index[target];
      await writeModIndex(inst.id, index);
      throw new Error(`OptiFine needs OptiFabric to run on ${inst.loader === "quilt" ? "Quilt" : "Fabric"}, and OptiFabric isn't available for Minecraft ${inst.mcVersion} (${e.message}). Sodium and Iris do the same job on Fabric.`);
    }
  }
}

/** Installs a downloaded OptiFine jar into an instance. `fileName` is the name it came with. */
export async function installOptifine(inst, jarPath, { fileName = basename(jarPath), onProgress } = {}) {
  if (inst.loader === "neoforge") throw new Error("OptiFine doesn't work with NeoForge. Use a vanilla or Forge instance, or try Embeddium/Sodium instead.");
  let zip;
  try {
    zip = new AdmZip(jarPath);
  } catch {
    throw new Error("That file isn't a working OptiFine jar.");
  }
  const version = readJarVersion(zip) ?? parseOptifineFile(fileName);
  if (!version) throw new Error("That doesn't look like an OptiFine jar.");
  if (version.mc !== inst.mcVersion) throw new Error(`That OptiFine is for Minecraft ${version.mc}, but this instance is ${inst.mcVersion}.`);
  if (inst.loader === "vanilla") await installVanilla(inst, zip, jarPath, version, onProgress);
  else await installAsMod(inst, jarPath, version, fileName);
  return { edition: editionLabel(version.edition), asMod: inst.loader !== "vanilla" };
}
