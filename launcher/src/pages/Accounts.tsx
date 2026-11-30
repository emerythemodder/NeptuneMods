import { Check, Plus, X } from "lucide-react";
import { useState } from "react";
import { bridge, call } from "../bridge";
import { Empty, Notice } from "../components/ui";
import { accountsStore, headUrl, refreshAccounts } from "../state";
import { tr } from "../shared/lib/i18n";

export function Accounts() {
  const accounts = accountsStore.use();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offlineName, setOfflineName] = useState("");

  const add = async () => {
    setBusy(true);
    setError("");
    try {
      await call(bridge.accounts.add());
      await refreshAccounts();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const act = (p: Promise<unknown>) => p.then(refreshAccounts, (e) => setError((e as Error).message));

  return (
    <div className="max-w-2xl">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">{tr("Accounts")}</h1>
          <p className="mt-1 text-[13px] text-muted">{tr("Sign in with the Microsoft account that owns Minecraft: Java Edition.")}</p>
        </div>
        {accounts?.configured && (
          <button className="btn btn-primary" onClick={add} disabled={busy}>
            <Plus size={14} /> {busy ? tr("Finish in your browser…") : tr("Add Microsoft account")}
          </button>
        )}
      </div>

      {accounts?.devOffline && (
        <form
          className="panel mb-4 space-y-2 border-amber-500/40 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            act(call(bridge.accounts.addOffline(offlineName)).then(() => setOfflineName("")));
          }}
        >
          <div className="flex items-center gap-2">
            <span className="chip border-amber-500/40 text-amber-500">{tr("Dev build")}</span>
            <span className="text-[13px] font-medium">{tr("Offline player")}</span>
          </div>
          <p className="text-[12px] text-muted">
            {tr("For testing on your own computer while Mojang reviews the app. Works for singleplayer and offline-mode servers only. This option doesn't exist in the installer.")}</p>
          <div className="flex gap-2">
            <input className="input max-w-xs" placeholder={tr("Player name")} value={offlineName} maxLength={16} onChange={(e) => setOfflineName(e.target.value)} />
            <button className="btn" disabled={offlineName.trim().length < 3}>
              <Plus size={14} /> {" "}{tr("Add offline player")}</button>
          </div>
        </form>
      )}

      {accounts && !accounts.configured && (
        <div className="mb-4">
          <Notice>{tr("Microsoft sign-in isn't set up in this build yet. Whoever builds the launcher needs to add an Azure app ID; see SETUP-MICROSOFT.md.")}</Notice>
        </div>
      )}
      {busy && (
        <div className="mb-4">
          <Notice>{tr("Your browser opened Microsoft's sign-in page. Sign in there, then come back here.")}</Notice>
        </div>
      )}
      {error && (
        <div className="mb-4">
          <Notice tone="error">{error}</Notice>
        </div>
      )}

      {accounts && accounts.list.length === 0 ? (
        <Empty title={tr("No accounts yet")}>{tr("Add a Microsoft account to play. Neptune checks that it owns Minecraft: Java Edition.")}</Empty>
      ) : (
        <div className="panel divide-y divide-line">
          {accounts?.list.map((a) => {
            const active = a.uuid === accounts.active;
            return (
              <div key={a.uuid} className="flex items-center gap-3 px-4 py-3">
                <img src={headUrl(a.uuid, 64)} alt="" width={40} height={40} className="rounded" style={{ imageRendering: "pixelated" }} />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{a.name}</div>
                  <div className="text-[12px] text-faint">{a.offline ? tr("Offline player (dev build only)") : tr("Owns Minecraft: Java Edition")}</div>
                </div>
                {active ? (
                  <span className="flex items-center gap-1 text-[12px] text-accent">
                    <Check size={14} /> {" "}{tr("Playing as")}</span>
                ) : (
                  <button className="btn" onClick={() => act(call(bridge.accounts.setActive(a.uuid)))}>
                    {tr("Use")}</button>
                )}
                <button
                  className="btn btn-ghost btn-icon"
                  aria-label={tr("Sign out {a}", { a: a.name })}
                  onClick={() => confirm(tr("Sign out {a}?", { a: a.name })) && act(call(bridge.accounts.remove(a.uuid)))}
                >
                  <X size={14} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
