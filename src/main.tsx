import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { watchSystemTheme } from "./lib/appearance";
import { initAuth } from "./lib/auth";
import { initSync } from "./lib/sync";
import "./index.css";
import { startBubbles, stopBubbles } from "./lib/bubbles";
import { settingsStore } from "./lib/store";

watchSystemTheme();
initSync();
initAuth();

// The floating bubbles can be switched off in Settings (also when that setting syncs from the account).
const syncBubbles = () => (settingsStore.get().bubbles ? startBubbles() : stopBubbles());
syncBubbles();
settingsStore.subscribe(syncBubbles);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
