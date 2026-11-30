// The only bridge between the window and the rest of the computer. It exposes named
// actions; the window can't run arbitrary code or reach the file system directly.

const { contextBridge, ipcRenderer } = require("electron");

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);
const on = (channel) => (fn) => {
  const listener = (_e, payload) => fn(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld("neptune", {
  info: call("app:info"),
  openUrl: call("shell:open"),
  accounts: {
    list: call("accounts:list"),
    add: call("accounts:add"),
    addOffline: call("accounts:addOffline"),
    remove: call("accounts:remove"),
    setActive: call("accounts:setActive"),
  },
  versions: {
    minecraft: call("versions:minecraft"),
    loaders: call("versions:loaders"),
  },
  instances: {
    list: call("instances:list"),
    create: call("instances:create"),
    update: call("instances:update"),
    delete: call("instances:delete"),
    open: call("instances:open"),
    content: call("instances:content"),
    toggle: call("instances:toggle"),
    removeContent: call("instances:removeContent"),
    worlds: call("instances:worlds"),
    openWorlds: call("instances:openWorlds"),
    addFiles: call("instances:addFiles"),
    installedProjects: call("instances:installedProjects"),
  },
  content: { install: call("content:install") },
  updates: { check: call("updates:check"), apply: call("updates:apply") },
  modpacks: { install: call("modpacks:install"), import: call("modpacks:import"), export: call("modpacks:export"), onOpened: on("pack-opened") },
  settings: { get: call("settings:get"), update: call("settings:update") },
  openData: call("app:openData"),
  optifine: { list: call("optifine:list"), install: call("optifine:install"), addFile: call("optifine:addFile"), remove: call("optifine:remove") },
  frame: {
    minimize: call("frame:minimize"),
    toggleMaximize: call("frame:toggleMaximize"),
    close: call("frame:close"),
    isMaximized: call("frame:isMaximized"),
    onState: on("frame-state"),
  },
  bedrock: { install: call("bedrock:install") },
  game: {
    play: call("game:play"),
    stop: call("game:stop"),
    running: call("game:running"),
    onProgress: on("progress"),
    onLog: on("log"),
    onState: on("game-state"),
  },
});
