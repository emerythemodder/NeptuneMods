import { app, BrowserWindow, dialog, ipcMain, safeStorage, screen, session, shell } from "electron";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { addAccount, addOfflineAccount, listAccounts, removeAccount, setActive, setDevOffline, useCrypto } from "./accounts.js";
import { MS_CLIENT_ID } from "./config.js";
import { fetchBedrockFile, installContent } from "./content.js";
import { addLocalFiles, createInstance, deleteInstance, getInstance, listContent, listInstances, listWorlds, readModIndex, removeContent, setContentEnabled, setOptifine, updateInstance } from "./instances.js";
import { play, runningIds, stop } from "./launch.js";
import { listReleases, loaderVersions } from "./minecraft.js";
import { importModpackFile, installModpackProject } from "./modpacks.js";
import { exportNeptunePack, PACK_EXT } from "./neptunepack.js";
import { downloadPage, installOptifine, listOptifine, parseOptifineFile } from "./optifine.js";
import { getSettings, updateSettings } from "./settings.js";
import { applyUpdate, checkUpdates } from "./updates.js";
import { assertInstanceId, dataRoot, paths, setDataRoot } from "./paths.js";

const here = dirname(fileURLToPath(import.meta.url));
let win = null;

setDataRoot(app.getPath("userData"));

// Dev-only offline players: never in packaged (installer) builds.
const devOffline = !app.isPackaged && process.argv.includes("--dev-offline");
setDevOffline(devOffline);

// Tokens are encrypted with the operating system's keychain (DPAPI on Windows).
useCrypto({
  encrypt: (s) => (safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(s).toString("base64") : s),
  decrypt: (s) => (safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(s, "base64")) : s),
});

const emit = (channel, payload) => win?.webContents.send(channel, payload);

const isHttps = (u) => {
  try {
    return new URL(u).protocol === "https:";
  } catch {
    return false;
  }
};

/** Every handler returns { ok, data } or { ok: false, error, url } so the UI can show friendly errors. */
function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (e) {
      return { ok: false, error: e?.message ?? String(e), code: e?.code, url: e?.url };
    }
  });
}

handle("app:info", () => ({ version: app.getVersion(), msConfigured: Boolean(MS_CLIENT_ID), dataDir: dataRoot(), devOffline }));
handle("shell:open", (url) => {
  if (!isHttps(url)) throw new Error("Only web links can be opened.");
  return shell.openExternal(url);
});

handle("accounts:list", () => listAccounts());
handle("accounts:add", () => addAccount((url) => shell.openExternal(url)));
handle("accounts:addOffline", (name) => addOfflineAccount(name));
handle("accounts:remove", (uuid) => removeAccount(String(uuid)));
handle("accounts:setActive", (uuid) => setActive(String(uuid)));

handle("versions:minecraft", () => listReleases());
handle("versions:loaders", (loader, mc) => loaderVersions(String(loader), String(mc)));

handle("instances:list", async () => (await listInstances()).map((i) => ({ ...i, running: runningIds().includes(i.id) })));
handle("instances:create", (input) => createInstance(input ?? {}));
handle("instances:update", (id, patch) => updateInstance(assertInstanceId(id), patch ?? {}));
handle("instances:delete", (id) => {
  if (runningIds().includes(id)) throw new Error("Close the game before deleting this instance.");
  return deleteInstance(assertInstanceId(id));
});
handle("instances:open", async (id) => {
  const dir = paths.gameDir(assertInstanceId(id));
  await mkdir(dir, { recursive: true });
  return shell.openPath(dir);
});
handle("instances:content", (id) => listContent(assertInstanceId(id)));
handle("instances:toggle", (id, kind, file, enabled) => setContentEnabled(assertInstanceId(id), kind, file, Boolean(enabled)));
handle("instances:removeContent", (id, kind, file) => removeContent(assertInstanceId(id), kind, file));

handle("content:install", async (id, req) => installContent(await getInstance(assertInstanceId(id)), req ?? {}));
handle("bedrock:install", async (req) => {
  const dir = join(tmpdir(), "neptune-bedrock");
  await mkdir(dir, { recursive: true });
  const file = await fetchBedrockFile(req ?? {}, dir);
  // Opening an add-on hands it to Minecraft for Windows, which imports it.
  const err = await shell.openPath(file);
  if (err) throw new Error(`Couldn't open the add-on: ${err}. Is Minecraft for Windows (Bedrock) installed?`);
  return { file };
});

handle("instances:worlds", (id) => listWorlds(assertInstanceId(id)));
handle("instances:openWorlds", async (id) => {
  const dir = join(paths.gameDir(assertInstanceId(id)), "saves");
  await mkdir(dir, { recursive: true });
  return shell.openPath(dir);
});
handle("instances:addFiles", async (id) => {
  const r = await dialog.showOpenDialog(win, {
    title: "Add mods or resource packs",
    properties: ["openFile", "multiSelections"],
    filters: [{ name: "Mods and resource packs", extensions: ["jar", "zip"] }],
  });
  return r.canceled ? [] : addLocalFiles(assertInstanceId(id), r.filePaths);
});
/** "source:projectId" for everything installed, so Discover can hide or mark it. */
handle("instances:installedProjects", async (id) =>
  Object.values(await readModIndex(assertInstanceId(id))).map((e) => `${e.source}:${e.projectId}`),
);

handle("updates:check", async (id) => checkUpdates(await getInstance(assertInstanceId(id))));
handle("updates:apply", async (id, update) => applyUpdate(await getInstance(assertInstanceId(id)), update ?? {}));

const packProgress = (key) => (p) => emit("progress", { id: key, ...p });
handle("modpacks:install", async (req) => {
  const settings = await getSettings();
  const key = `pack:${req?.source}:${req?.projectId}`;
  return installModpackProject(req ?? {}, { memoryMb: settings.defaultMemoryMb, onProgress: packProgress(key) });
});
handle("modpacks:import", async () => {
  const r = await dialog.showOpenDialog(win, {
    title: "Import a modpack",
    properties: ["openFile"],
    filters: [{ name: "Modpacks", extensions: [PACK_EXT, "mrpack", "zip"] }],
  });
  if (r.canceled) return null;
  const settings = await getSettings();
  return importModpackFile(r.filePaths[0], { memoryMb: settings.defaultMemoryMb, onProgress: packProgress("pack:import") });
});

/**
 * Opens optifine.net's download page for one file in its own window. The player clicks
 * Download there (seeing the author's page and ads, as OptiFine asks); we catch the file
 * instead of saving it to Downloads. Resolves null if they close the window.
 */
async function downloadOptifine(file, onProgress) {
  const dir = join(tmpdir(), "neptune-optifine");
  await mkdir(dir, { recursive: true });
  const ses = session.fromPartition("optifine");
  return new Promise((resolve, reject) => {
    let finished = false;
    const child = new BrowserWindow({
      parent: win,
      width: 1000,
      height: 760,
      title: "Download OptiFine",
      autoHideMenuBar: true,
      backgroundColor: "#ffffff",
      webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    child.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    const onDownload = (_e, item) => {
      const name = item.getFilename();
      let host = "";
      try {
        host = new URL(item.getURL()).hostname;
      } catch {
        // Leave it empty, which is rejected below.
      }
      // Only the OptiFine jar from optifine.net; anything else an ad tries to download is dropped.
      if (!/\.jar$/i.test(name) || !(host === "optifine.net" || host.endsWith(".optifine.net"))) return item.cancel();
      const target = join(dir, `${Date.now()}-${basename(name)}`);
      item.setSavePath(target);
      item.on("updated", () => onProgress({ stage: "Downloading OptiFine", done: item.getReceivedBytes(), total: item.getTotalBytes() || 1 }));
      item.once("done", (_e2, state) => {
        finished = true;
        if (!child.isDestroyed()) child.close();
        if (state === "completed") resolve({ path: target, name });
        else reject(new Error("The OptiFine download didn't finish. Try again."));
      });
    };
    ses.on("will-download", onDownload);
    child.on("closed", () => {
      ses.removeListener("will-download", onDownload);
      if (!finished) resolve(null);
    });
    child.loadURL(downloadPage(file));
  });
}

const optifineProgress = (id) => (p) => emit("progress", { id: `optifine:${id}`, ...p });
handle("optifine:list", (mc) => listOptifine(String(mc)));
handle("optifine:install", async (id, file) => {
  const inst = await getInstance(assertInstanceId(id));
  if (!parseOptifineFile(file)) throw new Error("Unknown OptiFine version.");
  const got = await downloadOptifine(file, optifineProgress(inst.id));
  if (!got) return null;
  try {
    return await installOptifine(inst, got.path, { fileName: got.name, onProgress: optifineProgress(inst.id) });
  } finally {
    await rm(got.path, { force: true });
  }
});
handle("optifine:addFile", async (id) => {
  const inst = await getInstance(assertInstanceId(id));
  const r = await dialog.showOpenDialog(win, { title: "Choose an OptiFine jar", properties: ["openFile"], filters: [{ name: "OptiFine", extensions: ["jar"] }] });
  if (r.canceled) return null;
  return installOptifine(inst, r.filePaths[0], { onProgress: optifineProgress(inst.id) });
});
handle("optifine:remove", (id) => setOptifine(assertInstanceId(id), null));

// The window draws its own title bar (Shell.tsx); these are its buttons.
handle("frame:minimize", () => win?.minimize());
handle("frame:toggleMaximize", () => (win?.isMaximized() ? win.unmaximize() : win?.maximize()));
handle("frame:close", () => win?.close());
handle("frame:isMaximized", () => Boolean(win?.isMaximized()));

handle("modpacks:export", async (id) => {
  const inst = await getInstance(assertInstanceId(id));
  const r = await dialog.showSaveDialog(win, {
    title: "Export modpack",
    defaultPath: join(app.getPath("downloads"), `${inst.name.replace(/[<>:"/\|?*]/g, "_")}.${PACK_EXT}`),
    filters: [{ name: "Neptune modpack", extensions: [PACK_EXT] }],
  });
  return r.canceled || !r.filePath ? null : exportNeptunePack(inst.id, r.filePath);
});

/** A .neptunepack double-clicked in Explorer arrives as a command-line argument. */
const packArg = (argv) => argv.find((a) => a.toLowerCase().endsWith(`.${PACK_EXT}`));
async function openPackFile(file) {
  try {
    const settings = await getSettings();
    const r = await importModpackFile(file, { memoryMb: settings.defaultMemoryMb, onProgress: packProgress("pack:import") });
    emit("pack-opened", { instanceId: r.instance.id, skipped: r.skipped });
  } catch (e) {
    emit("pack-opened", { error: e?.message ?? String(e) });
  }
}

handle("settings:get", () => getSettings());
handle("settings:update", async (patch) => {
  const next = await updateSettings(patch ?? {});
  if (wantsDesktopBubbles(next)) openBubbleOverlay();
  else closeBubbleOverlay();
  return next;
});

// ── Desktop bubbles: a transparent, click-through, always-on-top window over the launcher's display.
// Bubbles rise out of the launcher and drift across the desktop, but only while Neptune is the app in
// front. Switching to another app, minimizing or starting a game pops them and takes the overlay away.
let bubbleWin = null;
let bubbleTimer = null;
let bubbleHideTimer = null;
const wantsDesktopBubbles = (s) => s.bubbles !== false && s.desktopBubbles !== false;
const launcherInFront = () => !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && win.isFocused();
function bubbleState() {
  if (!bubbleWin || bubbleWin.isDestroyed() || !win || win.isDestroyed()) return;
  const b = win.getBounds();
  // work area = the screen minus the taskbar, so bubbles never cover it (or make Windows think something is fullscreen)
  const { workArea: bounds } = screen.getDisplayMatching(b);
  const cur = bubbleWin.getBounds();
  if (cur.x !== bounds.x || cur.y !== bounds.y || cur.width !== bounds.width || cur.height !== bounds.height) bubbleWin.setBounds(bounds);
  const playing = runningIds().length > 0;
  const front = launcherInFront();
  bubbleWin.webContents.send("bubbles:launcher", { x: b.x - bounds.x, y: b.y - bounds.y, w: b.width, h: b.height, visible: front, playing });
  if (front && !playing) {
    clearTimeout(bubbleHideTimer);
    bubbleHideTimer = null;
    if (!bubbleWin.isVisible()) bubbleWin.showInactive();
  } else if (bubbleWin.isVisible() && !bubbleHideTimer) {
    // let the bubbles pop first, then take the overlay off the screen
    bubbleHideTimer = setTimeout(() => {
      bubbleHideTimer = null;
      if (bubbleWin && !bubbleWin.isDestroyed() && !(launcherInFront() && runningIds().length === 0)) bubbleWin.hide();
    }, playing ? 0 : 450);
  }
}
function openBubbleOverlay() {
  if (!win || win.isDestroyed() || (bubbleWin && !bubbleWin.isDestroyed())) return;
  const { workArea: bounds } = screen.getDisplayMatching(win.getBounds());
  bubbleWin = new BrowserWindow({
    ...bounds,
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    alwaysOnTop: true,
    backgroundColor: "#00000000",
    title: "Neptune bubbles",
    webPreferences: { preload: join(here, "bubbles-preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  bubbleWin.setAlwaysOnTop(true, "floating");
  bubbleWin.setIgnoreMouseEvents(true, { forward: true });
  bubbleWin.webContents.on("will-navigate", (e) => e.preventDefault());
  bubbleWin.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  bubbleWin.once("ready-to-show", () => { if (launcherInFront()) bubbleWin?.showInactive(); bubbleState(); });
  bubbleWin.webContents.on("did-finish-load", bubbleState);
  bubbleWin.on("closed", () => { bubbleWin = null; clearInterval(bubbleTimer); clearTimeout(bubbleHideTimer); bubbleHideTimer = null; });
  bubbleTimer = setInterval(bubbleState, 1500);
  if (process.env.VITE_DEV_SERVER_URL) bubbleWin.loadURL(new URL("bubbles.html", process.env.VITE_DEV_SERVER_URL).toString());
  else bubbleWin.loadFile(join(here, "..", "dist", "bubbles.html"));
}
function closeBubbleOverlay() {
  if (bubbleWin && !bubbleWin.isDestroyed()) bubbleWin.close();
}
ipcMain.on("bubbles:interactive", (e, on) => {
  if (!bubbleWin || bubbleWin.isDestroyed() || e.sender !== bubbleWin.webContents) return;
  bubbleWin.setIgnoreMouseEvents(!on, { forward: true });
});
handle("app:openData", () => shell.openPath(dataRoot()));

handle("game:play", async (id) => {
  await play(assertInstanceId(id), emit);
  if ((await getSettings()).closeOnLaunch) win?.minimize();
});
handle("game:stop", (id) => stop(assertInstanceId(id)));
handle("game:running", () => runningIds());

function createWindow() {
  win = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: "#100d16",
    title: devOffline ? "Neptune Launcher (dev, offline players on)" : "Neptune Launcher",
    icon: join(here, "..", "build", "icon.png"),
    autoHideMenuBar: true,
    // No system title bar; Shell.tsx draws one. Windows keeps the resizable frame and snapping.
    titleBarStyle: "hidden",
    webPreferences: {
      preload: join(here, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  // Links open in the real browser; the app window never navigates away.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isHttps(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  // Reloading the app page itself is allowed (the language switch reloads); anything else is blocked.
  const samePage = (u) => String(u || "").split("#")[0] === win.webContents.getURL().split("#")[0];
  win.webContents.on("will-navigate", (e, url) => {
    if (!samePage(e.url ?? url)) e.preventDefault();
  });
  for (const ev of ["maximize", "unmaximize"]) win.on(ev, () => emit("frame-state", { maximized: win.isMaximized() }));
  for (const ev of ["move", "resize", "minimize", "restore", "show", "hide", "focus", "blur"]) win.on(ev, bubbleState);
  win.on("closed", closeBubbleOverlay);
  if (process.env.VITE_DEV_SERVER_URL) win.loadURL(process.env.VITE_DEV_SERVER_URL);
  else win.loadFile(join(here, "..", "dist", "index.html"));
}

// One window only: opening a pack while Neptune runs hands it to the running copy.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on("second-instance", (_e, argv) => {
  if (win?.isMinimized()) win.restore();
  win?.focus();
  const file = packArg(argv);
  if (file) openPackFile(file);
});

app.whenReady().then(async () => {
  if (!gotLock) return;
  await mkdir(dataRoot(), { recursive: true });
  createWindow();
  if (wantsDesktopBubbles(await getSettings())) win.webContents.once("did-finish-load", () => openBubbleOverlay());
  const file = packArg(process.argv);
  if (file) win.webContents.once("did-finish-load", () => openPackFile(file));
  app.on("activate", () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
