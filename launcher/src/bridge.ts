// Typed access to the actions the preload script exposes (electron/preload.cjs).

export type Loader = "vanilla" | "fabric" | "quilt" | "forge" | "neoforge";

export const LOADER_LABEL: Record<Loader, string> = { vanilla: "Vanilla", fabric: "Fabric", quilt: "Quilt", forge: "Forge", neoforge: "NeoForge" };
export type ContentKind = "mod" | "resourcepack" | "shader";
export type InstallSource = "neptune" | "modrinth" | "curseforge";

export interface Instance {
  id: string;
  name: string;
  mcVersion: string;
  loader: Loader;
  loaderVersion: string | null;
  memoryMb: number;
  created: string;
  lastPlayed: string | null;
  playTimeMs?: number;
  icon?: string | null;
  pack?: { source: InstallSource; projectId: string; versionId: string; versionName: string } | null;
  /** OptiFine on a vanilla instance (on Forge/Fabric it's a file in mods instead). */
  optifine?: { id: string; edition: string; preview: boolean } | null;
  running?: boolean;
}

export interface OptifineVersion {
  file: string;
  name: string;
  mc: string;
  edition: string;
  preview: boolean;
  /** The Forge build it works with, or null when it doesn't support Forge. */
  forge: string | null;
  date: string;
}

export interface Update {
  source: InstallSource;
  projectId: string;
  kind: ContentKind;
  versionName: string;
}

export interface Settings {
  defaultMemoryMb: number;
  openLogsOnLaunch: boolean;
  closeOnLaunch: boolean;
  /** Any bubbles at all. */
  bubbles: boolean;
  /** Let bubbles float out over the desktop (while Neptune is in front) instead of staying in the window. */
  desktopBubbles: boolean;
}

export interface PackResult {
  instance: Instance;
  skipped: { title: string; url: string | null }[];
}

export interface Account {
  uuid: string;
  name: string;
  skinUrl: string | null;
  skinVariant: string;
  /** Dev-build-only player with no Microsoft account. */
  offline: boolean;
}

export interface ContentFile {
  kind: ContentKind;
  file: string;
  base: string;
  enabled: boolean;
  size: number;
  title?: string;
  icon?: string | null;
  source?: InstallSource;
  versionName?: string;
}

export interface Progress {
  id: string;
  stage: string;
  done: number;
  total: number;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: string; code?: string; url?: string };

interface Bridge {
  info(): Promise<Result<{ version: string; msConfigured: boolean; dataDir: string; devOffline: boolean }>>;
  openData(): Promise<Result<string>>;
  openUrl(url: string): Promise<Result<void>>;
  accounts: {
    list(): Promise<Result<{ active: string | null; list: Account[]; configured: boolean; devOffline: boolean }>>;
    add(): Promise<Result<Account>>;
    addOffline(name: string): Promise<Result<Account>>;
    remove(uuid: string): Promise<Result<void>>;
    setActive(uuid: string): Promise<Result<void>>;
  };
  versions: {
    minecraft(): Promise<Result<string[]>>;
    loaders(loader: Loader, mc: string): Promise<Result<{ version: string; stable: boolean }[]>>;
  };
  instances: {
    list(): Promise<Result<Instance[]>>;
    create(input: Partial<Instance>): Promise<Result<Instance>>;
    update(id: string, patch: Partial<Instance>): Promise<Result<Instance>>;
    delete(id: string): Promise<Result<void>>;
    open(id: string): Promise<Result<string>>;
    content(id: string): Promise<Result<ContentFile[]>>;
    toggle(id: string, kind: ContentKind, file: string, enabled: boolean): Promise<Result<void>>;
    removeContent(id: string, kind: ContentKind, file: string): Promise<Result<void>>;
    worlds(id: string): Promise<Result<{ name: string; lastPlayed: string }[]>>;
    openWorlds(id: string): Promise<Result<string>>;
    addFiles(id: string): Promise<Result<{ kind: ContentKind; file: string }[]>>;
    installedProjects(id: string): Promise<Result<string[]>>;
  };
  updates: {
    check(id: string): Promise<Result<Record<string, Update>>>;
    apply(id: string, update: Update): Promise<Result<unknown>>;
  };
  modpacks: {
    install(req: { source: InstallSource; projectId: string; versionId?: string }): Promise<Result<PackResult>>;
    import(): Promise<Result<PackResult | null>>;
    /** Saves the instance as a .neptunepack; returns the file path, or null if cancelled. */
    export(id: string): Promise<Result<string | null>>;
    /** A .neptunepack opened from Explorer was installed (or failed). */
    onOpened(fn: (r: { instanceId?: string; error?: string }) => void): () => void;
  };
  settings: {
    get(): Promise<Result<Settings>>;
    update(patch: Partial<Settings>): Promise<Result<Settings>>;
  };
  content: {
    install(id: string, req: { source: InstallSource; projectId: string; kind: ContentKind }): Promise<Result<{ installed: { title: string; file: string; dependency: boolean }[] }>>;
  };
  bedrock: { install(req: { source: InstallSource; projectId: string }): Promise<Result<{ file: string }>> };
  optifine: {
    list(mc: string): Promise<Result<OptifineVersion[]>>;
    /** Opens optifine.net's download page; null if the player closed it. */
    install(id: string, file: string): Promise<Result<{ edition: string; asMod: boolean } | null>>;
    addFile(id: string): Promise<Result<{ edition: string; asMod: boolean } | null>>;
    remove(id: string): Promise<Result<unknown>>;
  };
  frame: {
    minimize(): Promise<Result<void>>;
    toggleMaximize(): Promise<Result<void>>;
    close(): Promise<Result<void>>;
    isMaximized(): Promise<Result<boolean>>;
    onState(fn: (s: { maximized: boolean }) => void): () => void;
  };
  game: {
    play(id: string): Promise<Result<void>>;
    stop(id: string): Promise<Result<void>>;
    running(): Promise<Result<string[]>>;
    onProgress(fn: (p: Progress) => void): () => void;
    onLog(fn: (p: { id: string; line: string }) => void): () => void;
    onState(fn: (p: { id: string; running: boolean; code?: number }) => void): () => void;
  };
}

declare global {
  interface Window {
    neptune: Bridge;
  }
}

/** Looked up on use, so the UI preview can install its stand-in after this module loads. */
export const bridge = new Proxy({} as Bridge, { get: (_t, key) => window.neptune[key as keyof Bridge] });

export class BridgeError extends Error {
  constructor(
    message: string,
    public code?: string,
    public url?: string,
  ) {
    super(message);
  }
}

/** Unwraps a bridge result, throwing a BridgeError with the friendly message on failure. */
export async function call<T>(p: Promise<Result<T>>): Promise<T> {
  const r = await p;
  if (!r.ok) throw new BridgeError(r.error, r.code, r.url);
  return r.data;
}
