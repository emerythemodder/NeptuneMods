import { Check, Download } from "lucide-react";
import { useState } from "react";
import { bridge, call, type InstallSource } from "../bridge";
import { go, progressStore, refreshInstances } from "../state";
import { tr } from "../shared/lib/i18n";

/** Installs a modpack as a new instance, showing download progress, then opens it. */
export function InstallPackButton({ source, projectId, label = tr("Install") }: { source: InstallSource; projectId: string; label?: string }) {
  const progress = progressStore.use()[`pack:${source}:${projectId}`];
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  const install = async () => {
    setState("busy");
    setMessage("");
    try {
      const r = await call(bridge.modpacks.install({ source, projectId }));
      await refreshInstances();
      setState("done");
      if (r.skipped.length) setMessage(tr("{a} mod{b} must be downloaded from CurseForge by hand.", { a: r.skipped.length, b: r.skipped.length > 1 ? "s" : "" }));
      go({ name: "instance", id: r.instance.id });
    } catch (e) {
      setState("error");
      setMessage((e as Error).message);
    }
  };

  if (state === "busy") {
    const pct = progress && progress.total > 1 ? Math.round((progress.done / progress.total) * 100) : null;
    return (
      <div className="relative flex h-8 min-w-32 items-center justify-center overflow-hidden rounded-md border border-line bg-surface-2 px-3 text-[12px] text-muted">
        <div className="absolute inset-y-0 left-0 bg-accent-soft transition-all" style={{ width: `${pct ?? 100}%` }} />
        <span className="relative">{progress?.stage ?? tr("Starting")}{pct !== null && ` ${pct}%`}</span>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-end gap-1">
      {state === "done" ? (
        <span className="flex items-center gap-1 text-[12px] text-emerald-500">
          <Check size={14} /> {" "}{tr("Installed")}</span>
      ) : (
        <button className="btn btn-primary" onClick={install}>
          <Download size={14} /> {label}
        </button>
      )}
      {message && <span className={`max-w-56 text-right text-[11px] ${state === "error" ? "text-red-400" : "text-amber-500"}`}>{message}</span>}
    </div>
  );
}
