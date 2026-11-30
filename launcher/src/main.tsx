import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";
import { startBubbles } from "./bubbles";
import { bridge, call } from "./bridge";

// Running in a plain browser (UI preview): load sample data instead of the real app.
if ((import.meta.env.DEV || import.meta.env.VITE_UI_PREVIEW === "1") && !("neptune" in window)) await import("./devBridge");

// Bubbles live on the desktop overlay when that's on, float inside the window otherwise, or are switched off.
call(bridge.settings.get()).then((s) => s.bubbles !== false && !s.desktopBubbles && startBubbles(), () => startBubbles());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
