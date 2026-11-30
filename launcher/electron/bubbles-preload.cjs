// Bridge for the desktop-bubbles overlay window: it only learns where the launcher is and can ask
// to start/stop catching the mouse (so a click on a bubble pops it and other clicks pass through).
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktopBubbles", {
  onLauncher: (fn) => {
    const listener = (_e, payload) => fn(payload);
    ipcRenderer.on("bubbles:launcher", listener);
    return () => ipcRenderer.removeListener("bubbles:launcher", listener);
  },
  setInteractive: (on) => ipcRenderer.send("bubbles:interactive", Boolean(on)),
});
