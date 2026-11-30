// Forge and NeoForge. Their versions need files generated on your computer (patched game
// jars), so instead of reimplementing that, we run their official installers in
// command-line mode against our data folder, which uses the same layout as .minecraft.

import { spawn } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { download, fetchJson } from "./net.js";
import { dataRoot, paths } from "./paths.js";

const FORGE_MAVEN = "https://maven.minecraftforge.net/net/minecraftforge/forge";
const NEO_MAVEN = "https://maven.neoforged.net/releases/net/neoforged/neoforge";

/**
 * NeoForge numbers its builds after the game version: Minecraft 1.21.1 → 21.1.x,
 * 1.21 → 21.0.x, and from 26.1 on the game version itself (26.3 → 26.3.0.x).
 */
export function neoforgePrefix(mc) {
  const [a, b = "0", c = "0"] = mc.split(".");
  return a === "1" ? `${b}.${c}.` : `${a}.${b}.${c}.`;
}

export async function forgeVersions(mc) {
  const [all, promos] = await Promise.all([
    fetchJson("https://files.minecraftforge.net/net/minecraftforge/forge/maven-metadata.json"),
    fetchJson("https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json").catch(() => ({ promos: {} })),
  ]);
  const recommended = promos.promos?.[`${mc}-recommended`];
  return (all[mc] ?? [])
    .map((full) => full.slice(mc.length + 1))
    .reverse()
    .map((version) => ({ version, stable: version === recommended || !recommended }));
}

export async function neoforgeVersions(mc) {
  const res = await fetch(`${NEO_MAVEN}/maven-metadata.xml`);
  if (!res.ok) throw new Error(`NeoForge's server responded ${res.status}`);
  const xml = await res.text();
  const prefix = neoforgePrefix(mc);
  return [...xml.matchAll(/<version>([^<]+)<\/version>/g)]
    .map((m) => m[1])
    .filter((v) => v.startsWith(prefix))
    .reverse()
    .map((version) => ({ version, stable: !/beta|alpha/i.test(version) }));
}

export function loaderVersionId(loader, mc, version) {
  return loader === "neoforge" ? `neoforge-${version}` : `${mc}-forge-${version}`;
}

function installerUrl(loader, mc, version) {
  return loader === "neoforge"
    ? `${NEO_MAVEN}/${version}/neoforge-${version}-installer.jar`
    : `${FORGE_MAVEN}/${mc}-${version}/forge-${mc}-${version}-installer.jar`;
}

/**
 * Runs the official installer once per loader version and returns the version JSON it
 * writes. `java` is the Java the game will run on; the installer uses it too.
 */
export async function ensureForgeLike(loader, mc, version, java, onProgress) {
  const id = loaderVersionId(loader, mc, version);
  const jsonFile = join(paths.versions(), id, `${id}.json`);
  try {
    return JSON.parse(await readFile(jsonFile, "utf8"));
  } catch {
    // Not installed yet.
  }

  // The installers refuse to run without the official launcher's profile file.
  const profiles = join(dataRoot(), "launcher_profiles.json");
  if (!(await stat(profiles).catch(() => null))) await writeFile(profiles, JSON.stringify({ profiles: {} }));

  const label = loader === "neoforge" ? "NeoForge" : "Forge";
  const installer = join(tmpdir(), "neptune-installers", `${id}-installer.jar`);
  await mkdir(join(installer, ".."), { recursive: true });
  onProgress?.({ stage: `Downloading ${label}`, done: 0, total: 1 });
  await download(installerUrl(loader, mc, version), installer);

  // javaw has no console; use java so the installer's output can be read.
  const cli = java.replace(/javaw\.exe$/i, "java.exe");
  onProgress?.({ stage: `Installing ${label}`, done: 0, total: 1 });
  const output = [];
  const code = await new Promise((resolve, reject) => {
    const child = spawn(cli, ["-jar", installer, "--installClient", dataRoot()], { cwd: join(installer, ".."), windowsHide: true });
    const collect = (d) => {
      for (const line of d.toString().split(/\r?\n/)) {
        if (!line.trim()) continue;
        output.push(line);
        if (output.length > 200) output.shift();
        const step = line.match(/^\s*(Processor|Extracting|Downloading|Considering)\b.*$/);
        if (step) onProgress?.({ stage: `Installing ${label}`, done: 0, total: 1, detail: line.trim().slice(0, 80) });
      }
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.on("error", reject);
    child.on("exit", resolve);
  });

  try {
    return JSON.parse(await readFile(jsonFile, "utf8"));
  } catch {
    const tail = output.slice(-6).join(" | ");
    throw new Error(`${label} ${version} didn't install (exit code ${code}). ${tail}`);
  }
}
