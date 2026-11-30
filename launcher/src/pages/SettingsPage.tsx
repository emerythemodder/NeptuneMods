import { FolderOpen } from "lucide-react";
import { useState, type ReactNode } from "react";
import { bridge, call, type Settings } from "../bridge";
import { Notice } from "../components/ui";
import { useAsync } from "../shared/lib/useAsync";
import { startBubbles, stopBubbles } from "../bubbles";
import { settingsStore } from "../state";
import { LANGS, langPref, setLang, tr } from "../shared/lib/i18n";

function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 last:border-b-0">
      <div>
        <div className="font-medium">{title}</div>
        {hint && <div className="text-[12px] text-muted">{hint}</div>}
      </div>
      <div>{children}</div>
    </div>
  );
}

function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} className="switch disabled:opacity-40" />;
}

export function SettingsPage() {
  const settings = settingsStore.use();
  const info = useAsync(() => call(bridge.info()), []);
  const [error, setError] = useState("");

  const set = async (patch: Partial<Settings>) => {
    setError("");
    try {
      settingsStore.set(await call(bridge.settings.update(patch)));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  // Bubbles float inside the window only when they're on and not out on the desktop.
  const setBubbles = async (patch: Pick<Partial<Settings>, "bubbles" | "desktopBubbles">) => {
    await set(patch);
    const s = settingsStore.get();
    if (s.bubbles && !s.desktopBubbles) startBubbles();
    else stopBubbles();
  };

  return (
    <div className="max-w-2xl">
      <h1 className="mb-5 text-[22px] font-semibold tracking-tight">{tr("Settings")}</h1>
      {error && (
        <div className="mb-4">
          <Notice tone="error">{error}</Notice>
        </div>
      )}

      <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">{tr("Interface")}</h2>
      <div className="panel mb-6">
        <Row title={tr("Language")} hint={tr("Neptune restarts its window to switch.")}>
          <div className="seg">
            {LANGS.map((l) => (
              <button
                key={l.value}
                onClick={() => setLang(l.value)}
                aria-pressed={langPref() === l.value}
              >
                {l.value === "auto" ? tr("Auto") : l.label}
              </button>
            ))}
          </div>
        </Row>
        <Row title={tr("Bubbles")} hint={tr("Glassy bubbles float around Neptune. Click one to pop it.")}>
          <Switch on={settings.bubbles} onChange={(v) => setBubbles({ bubbles: v })} label={tr("Bubbles")} />
        </Row>
        <Row
          title={tr("Bubbles on the desktop")}
          hint={tr("While Neptune is the app in front, bubbles float out of the window and across your desktop. They pop when you switch to another app or start a game.")}
        >
          <Switch
            on={settings.bubbles && settings.desktopBubbles}
            disabled={!settings.bubbles}
            onChange={(v) => setBubbles({ desktopBubbles: v })}
            label={tr("Bubbles on the desktop")}
          />
        </Row>
      </div>

      <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">{tr("Game")}</h2>
      <div className="panel mb-6">
        <Row title={tr("Default memory")} hint={tr("Used for new instances and modpacks. You can change it per instance.")}>
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={2}
              max={16}
              value={settings.defaultMemoryMb / 1024}
              onChange={(e) => set({ defaultMemoryMb: Number(e.target.value) * 1024 })}
              className="w-40 accent-[var(--accent)]"
            />
            <span className="num w-12 text-right">{settings.defaultMemoryMb / 1024} {" "}{tr("GB")}</span>
          </div>
        </Row>
        <Row title={tr("Show logs when a game starts")} hint={tr("Switch to the Logs tab automatically.")}>
          <Switch on={settings.openLogsOnLaunch} onChange={(v) => set({ openLogsOnLaunch: v })} label={tr("Show logs when a game starts")} />
        </Row>
        <Row title={tr("Minimize Neptune while playing")}>
          <Switch on={settings.closeOnLaunch} onChange={(v) => set({ closeOnLaunch: v })} label={tr("Minimize Neptune while playing")} />
        </Row>
      </div>

      <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">{tr("Storage")}</h2>
      <div className="panel mb-6">
        <Row title={tr("Data folder")} hint={info.data?.dataDir ?? "…"}>
          <button className="btn" onClick={() => call(bridge.openData())}>
            <FolderOpen size={14} /> {" "}{tr("Open")}</button>
        </Row>
      </div>

      <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">{tr("About")}</h2>
      <div className="panel">
        <Row title={tr("Neptune Launcher")} hint={tr("Version {a}{b}", { a: info.data?.version ?? "…", b: info.data?.devOffline ? " · dev build, offline players on" : "" })}>
          <button className="btn" onClick={() => bridge.openUrl("https://neptunemc.com")}>
            {tr("neptunemc.com")}</button>
        </Row>
      </div>
    </div>
  );
}
