// PREVIEW ONLY. Lets the UI run in a normal browser (npm run preview:ui) with sample
// instances, so screens can be checked without launching the app. main.tsx loads this only
// in development when the real Electron bridge is missing; it is never in the installer.

import type { Instance } from "./bridge";

type Listener = (p: unknown) => void;
const listeners: Record<string, Set<Listener>> = { progress: new Set(), log: new Set(), "game-state": new Set(), "frame-state": new Set(), "pack-opened": new Set() };
const emit = (ch: string, p: unknown) => listeners[ch].forEach((l) => l(p));
const ok = <T>(data: T) => Promise.resolve({ ok: true as const, data });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

const instances: Instance[] = [
  { id: "fabulously-optimized-a1b2c3", name: "Fabulously Optimized", mcVersion: "26.2", loader: "fabric", loaderVersion: "0.19.5", memoryMb: 4096, created: daysAgo(9), lastPlayed: daysAgo(1), playTimeMs: 38 * 3_600_000, icon: "https://cdn.modrinth.com/data/1KVo5zza/d8152911f8fd5d7e9a8c499fe89045af81fe816e_96.webp", pack: { source: "modrinth", projectId: "1KVo5zza", versionId: "x", versionName: "14.1.1" } },
  { id: "create-forge-d4e5f6", name: "Create 1.20.1", mcVersion: "1.20.1", loader: "forge", loaderVersion: "47.4.28", memoryMb: 6144, created: daysAgo(20), lastPlayed: daysAgo(4), playTimeMs: 6 * 3_600_000, icon: "https://cdn.modrinth.com/data/LNytGWDc/61d716699bcf1ec42ed4926a9e1c7311be6087e2_96.webp" },
  { id: "neoforge-26-3-778899", name: "NeoForge 26.3", mcVersion: "26.3", loader: "neoforge", loaderVersion: null, memoryMb: 4096, created: daysAgo(2), lastPlayed: null, playTimeMs: 0, icon: null },
  { id: "vanilla-26-3-aabbcc", name: "Vanilla 26.3", mcVersion: "26.3", loader: "vanilla", loaderVersion: null, memoryMb: 2048, created: daysAgo(30), lastPlayed: daysAgo(12), playTimeMs: 90 * 60_000, icon: null },
];

const content = [
  { kind: "mod", file: "sodium-fabric-0.6.jar", base: "sodium-fabric-0.6.jar", enabled: true, size: 1, title: "Sodium", icon: "https://cdn.modrinth.com/data/AANobbMI/295862f4724dc3f78df3447ad6072b2dcd3ef0c9_96.webp", source: "modrinth", versionName: "mc26.2-0.6.13" },
  { kind: "mod", file: "iris-1.8.jar", base: "iris-1.8.jar", enabled: true, size: 1, title: "Iris Shaders", icon: "https://cdn.modrinth.com/data/YL57xq9U/18d0e7f076d3d6ed5bedd472b853909aac5da202_96.webp", source: "modrinth", versionName: "1.8.12+26.2" },
  { kind: "mod", file: "modmenu-17.jar.disabled", base: "modmenu-17.jar", enabled: false, size: 1, title: "Mod Menu", icon: "https://cdn.modrinth.com/data/mOgUt4GM/5a20ed1450a0e1e79a1fe04e61bb4e5878bf1d20.png", source: "modrinth", versionName: "17.0.0" },
  { kind: "resourcepack", file: "FreshAnimations.zip", base: "FreshAnimations.zip", enabled: true, size: 1, title: "Fresh Animations", icon: "https://cdn.modrinth.com/data/50dA9Sha/3132c10e9e3c73fde9799720fd3da5561071708c_96.webp", source: "modrinth", versionName: "1.9.4" },
];

const running = new Set<string>();

async function fakeLaunch(id: string) {
  for (const [stage, total] of [["Java", 411], ["Libraries", 81], ["Game assets", 5147]] as const) {
    for (let d = 0; d <= total; d += Math.ceil(total / 8)) {
      emit("progress", { id, stage, done: Math.min(d, total), total });
      await wait(120);
    }
  }
  running.add(id);
  emit("game-state", { id, running: true });
  for (const line of ["[12:00:01] [main/INFO]: Loading Minecraft with Fabric Loader", "[12:00:04] [Render thread/INFO]: Backend library: LWJGL", "[12:00:06] [Render thread/INFO]: Sound engine started"]) {
    emit("log", { id, line });
    await wait(300);
  }
}

const on = (ch: string) => (fn: Listener) => {
  listeners[ch].add(fn);
  return () => listeners[ch].delete(fn);
};

window.neptune = {
  info: () => ok({ version: "preview", msConfigured: true, dataDir: "(preview)", devOffline: false }),
  openData: () => ok(""),
  openUrl: (url: string) => {
    window.open(url, "_blank");
    return ok(undefined);
  },
  accounts: {
    list: () => ok({ active: "8667ba71b85a4004af54457a9734eed7", list: [{ uuid: "8667ba71b85a4004af54457a9734eed7", name: "Steve", skinUrl: null, skinVariant: "CLASSIC", offline: false }], configured: true, devOffline: false }),
    add: () => Promise.resolve({ ok: false as const, error: "Sign-in isn't available in the preview." }),
    addOffline: () => Promise.resolve({ ok: false as const, error: "Not in the preview." }),
    remove: () => ok(undefined),
    setActive: () => ok(undefined),
  },
  versions: {
    minecraft: () => ok(["26.3", "26.2", "26.1.2", "1.21.11", "1.21.1", "1.20.1"]),
    loaders: () => ok([{ version: "0.20.1", stable: true }]),
  },
  instances: {
    list: () => ok(instances.map((i) => ({ ...i, running: running.has(i.id) }))),
    create: (input: Partial<Instance>) => {
      const inst = { ...instances[3], ...input, id: `new-${Date.now()}`, created: new Date().toISOString(), lastPlayed: null, playTimeMs: 0 } as Instance;
      instances.push(inst);
      return ok(inst);
    },
    update: (id: string, patch: Partial<Instance>) => {
      const i = instances.find((x) => x.id === id)!;
      Object.assign(i, patch);
      return ok(i);
    },
    delete: (id: string) => {
      instances.splice(instances.findIndex((x) => x.id === id), 1);
      return ok(undefined);
    },
    open: () => ok(""),
    content: (id: string) => ok(id === instances[0].id ? content : []),
    toggle: () => ok(undefined),
    removeContent: () => ok(undefined),
    worlds: () => ok([{ name: "New World", lastPlayed: daysAgo(1) }, { name: "Skyblock", lastPlayed: daysAgo(6) }]),
    openWorlds: () => ok(""),
    addFiles: () => ok([]),
    installedProjects: () => ok(["modrinth:AANobbMI", "modrinth:YL57xq9U"]),
  },
  content: { install: () => wait(900).then(() => ok({ installed: [{ title: "Example", file: "example.jar", dependency: false }] })) },
  updates: {
    check: () => ok({ "sodium-fabric-0.6.jar": { source: "modrinth", projectId: "AANobbMI", kind: "mod", versionName: "mc26.2-0.6.14" } }),
    apply: () => wait(800).then(() => ok(null)),
  },
  modpacks: {
    install: async ({ source, projectId }: { source: string; projectId: string }) => {
      const key = `pack:${source}:${projectId}`;
      for (let d = 0; d <= 50; d += 10) {
        emit("progress", { id: key, stage: "Downloading mods", done: d, total: 50 });
        await wait(200);
      }
      const inst = { ...instances[0], id: `pack-${Date.now()}`, name: "New modpack", lastPlayed: null, playTimeMs: 0 };
      instances.push(inst);
      return ok({ instance: inst, skipped: [] });
    },
    import: () => ok(null),
    export: () => ok("C:\Users\you\Downloads\Create 1.20.1.neptunepack"),
    onOpened: on("pack-opened"),
  },
  settings: {
    get: () => ok({ defaultMemoryMb: 4096, openLogsOnLaunch: true, closeOnLaunch: false, bubbles: true, desktopBubbles: false }),
    update: (p: object) => ok({ defaultMemoryMb: 4096, openLogsOnLaunch: true, closeOnLaunch: false, bubbles: true, desktopBubbles: false, ...p }),
  },
  bedrock: { install: () => ok({ file: "" }) },
  optifine: {
    list: (mc: string) =>
      wait(300).then(() =>
        ok(
          mc === "1.20.1"
            ? [
                { file: "preview_OptiFine_1.20.1_HD_U_I7_pre1.jar", name: "OptiFine HD U I7 pre1", mc, edition: "HD_U_I7_pre1", preview: true, forge: null, date: "02.03.2026" },
                { file: "OptiFine_1.20.1_HD_U_I6.jar", name: "OptiFine HD U I6", mc, edition: "HD_U_I6", preview: false, forge: "47.2.0", date: "21.12.2023" },
                { file: "OptiFine_1.20.1_HD_U_I5.jar", name: "OptiFine HD U I5", mc, edition: "HD_U_I5", preview: false, forge: "47.1.0", date: "08.06.2023" },
              ]
            : [{ file: `preview_OptiFine_${mc}_HD_U_K2_pre5.jar`, name: "OptiFine HD U K2 pre5", mc, edition: "HD_U_K2_pre5", preview: true, forge: null, date: "20.10.2026" }],
        ),
      ),
    install: async (id: string) => {
      for (let d = 0; d <= 7; d++) {
        emit("progress", { id: `optifine:${id}`, stage: "Downloading OptiFine", done: d, total: 7 });
        await wait(150);
      }
      const i = instances.find((x) => x.id === id)!;
      if (i.loader === "vanilla") i.optifine = { id: "x", edition: "HD_U_K2_pre5", preview: true };
      return ok({ edition: "HD U K2 pre5", asMod: i.loader !== "vanilla" });
    },
    addFile: () => ok(null),
    remove: (id: string) => {
      instances.find((x) => x.id === id)!.optifine = null;
      return ok(null);
    },
  },
  frame: {
    minimize: () => ok(undefined),
    toggleMaximize: () => ok(undefined),
    close: () => ok(undefined),
    isMaximized: () => ok(false),
    onState: on("frame-state"),
  },
  game: {
    play: (id: string) => fakeLaunch(id).then(() => ok(undefined)),
    stop: (id: string) => {
      running.delete(id);
      emit("game-state", { id, running: false, code: 0 });
      return ok(undefined);
    },
    running: () => ok([...running]),
    onProgress: on("progress"),
    onLog: on("log"),
    onState: on("game-state"),
  },
} as unknown as Window["neptune"];
