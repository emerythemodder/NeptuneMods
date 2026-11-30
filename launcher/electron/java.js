// Mojang's own Java builds, the same ones the official launcher uses. Each Minecraft version
// names the build it needs (javaVersion.component), so players never install Java themselves.

import { chmod, mkdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { download, fetchJson, pool } from "./net.js";
import { paths } from "./paths.js";

const RUNTIMES = "https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json";

export function platformKey(platform = process.platform, arch = process.arch) {
  if (platform === "win32") return arch === "arm64" ? "windows-arm64" : arch === "ia32" ? "windows-x86" : "windows-x64";
  if (platform === "darwin") return arch === "arm64" ? "mac-os-arm64" : "mac-os";
  return arch === "ia32" ? "linux-i386" : "linux";
}

export function javaExecutable(dir, platform = process.platform) {
  if (platform === "win32") return join(dir, "bin", "javaw.exe");
  if (platform === "darwin") return join(dir, "jre.bundle", "Contents", "Home", "bin", "java");
  return join(dir, "bin", "java");
}

/** Downloads (or verifies) the Java build a version needs and returns the java executable. */
export async function ensureJava(component, onProgress) {
  const all = await fetchJson(RUNTIMES);
  const entry = all[platformKey()]?.[component]?.[0];
  if (!entry) throw new Error(`Mojang doesn't provide Java "${component}" for this computer.`);
  const dir = join(paths.runtimes(), component);
  const manifest = await fetchJson(entry.manifest.url);
  const files = Object.entries(manifest.files);

  for (const [rel, f] of files) if (f.type === "directory") await mkdir(join(dir, rel), { recursive: true });

  const toFetch = files.filter(([, f]) => f.type === "file");
  await pool(
    toFetch,
    8,
    async ([rel, f]) => {
      const target = join(dir, rel);
      await download(f.downloads.raw.url, target, { sha1: f.downloads.raw.sha1, size: f.downloads.raw.size });
      if (f.executable && process.platform !== "win32") await chmod(target, 0o755);
    },
    (done, total) => onProgress?.({ stage: "Java", done, total }),
  );

  if (process.platform !== "win32") {
    for (const [rel, f] of files) {
      if (f.type === "link") await symlink(f.target, join(dir, rel)).catch(() => {});
    }
  }
  return javaExecutable(dir);
}
