// Pure helpers for reading Minecraft version files: rules, library paths, merging a mod
// loader's profile onto vanilla, and turning arguments into a command line. No I/O here,
// so it's all unit-tested (tests/versions.test.mjs).

const OS_NAME = { win32: "windows", darwin: "osx", linux: "linux" };

export function currentOs(platform = process.platform, arch = process.arch) {
  return { name: OS_NAME[platform] ?? "linux", arch: arch === "ia32" ? "x86" : arch };
}

/** Mojang's rule lists: the last matching rule wins, and no rules means allowed. */
export function ruleAllows(rules, { os = currentOs(), features = {} } = {}) {
  if (!rules?.length) return true;
  let allowed = false;
  for (const r of rules) {
    let matches = true;
    if (r.os) {
      if (r.os.name && r.os.name !== os.name) matches = false;
      if (r.os.arch && r.os.arch !== os.arch) matches = false;
    }
    if (r.features) {
      for (const [k, v] of Object.entries(r.features)) if (Boolean(features[k]) !== v) matches = false;
    }
    if (matches) allowed = r.action === "allow";
  }
  return allowed;
}

/** "group:artifact:version[:classifier][@ext]" → its path in a Maven repository. */
export function mavenPath(name) {
  const [coords, ext = "jar"] = name.split("@");
  const [group, artifact, version, classifier] = coords.split(":");
  const file = `${artifact}-${version}${classifier ? `-${classifier}` : ""}.${ext}`;
  return `${group.replace(/\./g, "/")}/${artifact}/${version}/${file}`;
}

/** group:artifact(:classifier), used to spot the same library at two versions. */
export function libraryKey(name) {
  const [group, artifact, , classifier] = name.split("@")[0].split(":");
  return `${group}:${artifact}${classifier ? `:${classifier}` : ""}`;
}

/**
 * Lays a loader profile (Fabric/Quilt) over the vanilla version it inherits from. The
 * loader's libraries win over vanilla copies of the same library.
 */
export function mergeVersion(vanilla, loader) {
  if (!loader) return vanilla;
  const loaderKeys = new Set(loader.libraries.map((l) => libraryKey(l.name)));
  return {
    ...vanilla,
    id: loader.id,
    inheritsFrom: vanilla.id,
    mainClass: loader.mainClass ?? vanilla.mainClass,
    libraries: [...loader.libraries, ...vanilla.libraries.filter((l) => !loaderKeys.has(libraryKey(l.name)))],
    arguments: vanilla.arguments
      ? {
          game: [...(vanilla.arguments.game ?? []), ...(loader.arguments?.game ?? [])],
          jvm: [...(vanilla.arguments.jvm ?? []), ...(loader.arguments?.jvm ?? [])],
        }
      : undefined,
    minecraftArguments: loader.minecraftArguments ?? vanilla.minecraftArguments,
  };
}

/**
 * Every library file a version needs on this computer: what to download, whether it goes
 * on the classpath, and whether it holds natives to unpack (versions before ~1.19).
 */
export function libraryFiles(version, os = currentOs()) {
  const out = [];
  for (const lib of version.libraries) {
    if (!ruleAllows(lib.rules, { os })) continue;
    const art = lib.downloads?.artifact;
    // Forge/NeoForge list files their installer generated locally with an empty url.
    if (art) out.push({ path: art.path ?? mavenPath(lib.name), url: art.url || null, sha1: art.sha1, size: art.size, classpath: true });
    else if (!lib.downloads && lib.url !== undefined) {
      // Fabric/Quilt style: just a Maven name and repository.
      const path = mavenPath(lib.name);
      out.push({ path, url: `${(lib.url || "https://libraries.minecraft.net/").replace(/\/?$/, "/")}${path}`, sha1: lib.sha1, size: lib.size, classpath: true });
    } else if (!lib.downloads && !art) {
      const path = mavenPath(lib.name);
      out.push({ path, url: `https://libraries.minecraft.net/${path}`, classpath: true });
    }
    const nativeKey = lib.natives?.[os.name]?.replace("${arch}", os.arch === "x86" ? "32" : "64");
    const native = nativeKey && lib.downloads?.classifiers?.[nativeKey];
    if (native) out.push({ path: native.path, url: native.url, sha1: native.sha1, size: native.size, classpath: false, natives: true, exclude: lib.extract?.exclude ?? [] });
  }
  // Same file listed twice (can happen after merging): keep the first.
  const seen = new Set();
  return out.filter((f) => (seen.has(f.path) ? false : seen.add(f.path)));
}

const PLACEHOLDER = /\$\{([a-zA-Z_]+)\}/g;
const fill = (s, vars) => s.replace(PLACEHOLDER, (m, k) => (k in vars ? String(vars[k]) : m));

function flatten(list, ctx, vars) {
  const out = [];
  for (const a of list) {
    if (typeof a === "string") out.push(fill(a, vars));
    else if (ruleAllows(a.rules, ctx)) for (const v of [].concat(a.value)) out.push(fill(v, vars));
  }
  return out;
}

/**
 * The full java command-line (after the java executable): memory, JVM arguments, main class,
 * then game arguments. Handles both the modern `arguments` format and the older
 * `minecraftArguments` string.
 */
export function buildArgs(version, vars, { os = currentOs(), memoryMb = 4096, features = {} } = {}) {
  const ctx = { os, features };
  const mem = [`-Xmx${memoryMb}M`, `-Xms${Math.min(512, memoryMb)}M`];
  if (version.arguments) {
    const jvm = flatten(version.arguments.jvm ?? [], ctx, vars);
    const game = flatten(version.arguments.game ?? [], ctx, vars);
    return [...mem, ...vars.loggingArgs, ...jvm, version.mainClass, ...game];
  }
  const jvm = [
    `-Djava.library.path=${vars.natives_directory}`,
    `-Dminecraft.launcher.brand=${vars.launcher_name}`,
    `-Dminecraft.launcher.version=${vars.launcher_version}`,
    "-cp",
    vars.classpath,
  ];
  const game = (version.minecraftArguments ?? "").split(" ").filter(Boolean).map((a) => fill(a, vars));
  return [...mem, ...vars.loggingArgs, ...jvm, version.mainClass, ...game];
}
