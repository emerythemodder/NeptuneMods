import { Check, Download, ExternalLink } from "lucide-react";
import { useState } from "react";
import { bridge, call, type Instance } from "../bridge";
import { progressStore, refreshInstances } from "../state";
import { ProjectIcon } from "./ui";
import { tr } from "../shared/lib/i18n";

/**
 * OptiFine as a search result. It isn't on Modrinth or CurseForge, so Install picks the newest
 * build for the instance and opens optifine.net's download page; Neptune installs the file.
 */
export function OptiFineResult({ inst }: { inst: Instance | undefined }) {
  const progress = progressStore.use()[inst ? `optifine:${inst.id}` : ""];
  const [state, setState] = useState<{
    busy?: boolean;
    done?: string;
    error?: string;
  }>({});
  const installed = Boolean(inst?.optifine);

  const install = async () => {
    if (!inst) return;
    setState({ busy: true });
    try {
      const versions = await call(bridge.optifine.list(inst.mcVersion));
      const pick =
        versions.find(
          (v) => !v.preview && (inst.loader !== "forge" || v.forge),
        ) ?? versions[0];
      if (!pick)
        throw new Error(
          tr("There's no OptiFine for Minecraft {a} yet.", { a: inst.mcVersion }),
        );
      const r = await call(bridge.optifine.install(inst.id, pick.file));
      await refreshInstances();
      setState(r ? { done: tr("OptiFine {a} installed", { a: r.edition }) } : {});
    } catch (e) {
      setState({ error: (e as Error).message });
    }
  };

  return (
    <div className="panel flex gap-4 p-4 hover:border-line-strong">
      <ProjectIcon src={null} alt={tr("OptiFine")} size={60} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-semibold">{tr("OptiFine")}</span>
          <span className="text-[12px] text-faint">{tr("by sp614x")}</span>
          <span className="chip">{tr("optifine.net")}</span>
        </div>
        <p className="mt-0.5 line-clamp-2 text-[13px] text-muted">
          {tr("Performance, shaders, connected textures and zoom. Works on Vanilla and Forge, and on Fabric through OptiFabric (added automatically).")}</p>
        <p className="mt-1.5 text-[12px] text-faint">
          {state.busy ? (
            (progress?.stage ??
            tr("Press Download on the optifine.net page that opened…"))
          ) : state.error ? (
            <span className="text-red-400">{state.error}</span>
          ) : (
            tr("Install opens optifine.net's download page. Press Download there and Neptune does the rest.")
          )}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2">
        {installed || state.done ? (
          <span className="flex items-center gap-1 pt-1.5 text-[12px] text-emerald-500">
            <Check size={14} /> {state.done ?? tr("Installed")}
          </span>
        ) : (
          <button
            className="btn"
            disabled={!inst || state.busy || inst.loader === "neoforge"}
            onClick={install}
            title={
              inst?.loader === "neoforge"
                ? tr("OptiFine doesn't work with NeoForge")
                : undefined
            }
          >
            <Download size={14} /> {state.busy ? tr("Installing…") : tr("Install")}
          </button>
        )}
        <button
          className="flex items-center gap-1 text-[11px] text-faint hover:text-fg"
          onClick={() => bridge.openUrl("https://optifine.net/downloads")}
        >
          {tr("Website")}{" "}<ExternalLink size={10} />
        </button>
      </div>
    </div>
  );
}
