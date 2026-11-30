import { Play, Square } from "lucide-react";
import { bridge, call } from "../bridge";
import { accountsStore, activeAccount, launch, progressStore, runningStore } from "../state";
import { tr } from "../shared/lib/i18n";

export function PlayButton({ id, big, onNeedAccount }: { id: string; big?: boolean; onNeedAccount?: () => void }) {
  const progress = progressStore.use()[id];
  const running = runningStore.use()[id];
  accountsStore.use();
  const h = big ? "h-10 px-5 text-[14px]" : "h-8 px-3";

  if (running) {
    return (
      <button className={`btn ${h}`} onClick={() => call(bridge.game.stop(id))}>
        <Square size={13} className="fill-current" /> {" "}{tr("Stop")}</button>
    );
  }
  if (progress) {
    const pct = progress.total > 1 ? Math.round((progress.done / progress.total) * 100) : null;
    return (
      <div className={`relative flex min-w-40 items-center justify-center overflow-hidden rounded-md border border-line bg-surface-2 text-[12px] text-muted ${h}`}>
        <div className="absolute inset-y-0 left-0 bg-accent-soft transition-all" style={{ width: `${pct ?? 100}%` }} />
        <span className="relative">
          {progress.stage}
          {pct !== null && ` ${pct}%`}
        </span>
      </div>
    );
  }
  return (
    <button className={`btn btn-primary ${h}`} onClick={() => (activeAccount() ? launch(id) : onNeedAccount?.())}>
      <Play size={14} className="fill-current" /> {" "}{tr("Play")}</button>
  );
}
