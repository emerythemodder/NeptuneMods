import { Check, Download, Trash2, Upload } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import type { SourceFilter } from "../api/search";
import { Notice, PageHeader, Select } from "../components/ui";
import { ACCENTS } from "../lib/appearance";
import { accountsEnabled, deleteAccount, signInMethods, signOut, useAuth } from "../lib/auth";
import { Link } from "../lib/router";
import { collectionsStore, profileStore, settingsStore, type Theme } from "../lib/store";
import { LANGS, langPref, setLang, tr } from "../lib/i18n";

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

export function SettingsPage() {
  const settings = settingsStore.use();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ tone: "info" | "error"; text: string } | null>(null);

  const exportData = () => {
    const data = { version: 1, profile: profileStore.get(), collections: collectionsStore.get().list, settings: settingsStore.get() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "neptune-data.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importData = async (f: File) => {
    try {
      const data = JSON.parse(await f.text());
      if (data.profile) profileStore.set((p) => ({ ...p, ...data.profile }));
      if (Array.isArray(data.collections)) collectionsStore.set({ list: data.collections });
      if (data.settings) settingsStore.set((s) => ({ ...s, ...data.settings }));
      setMsg({ tone: "info", text: tr("Imported.") });
    } catch {
      setMsg({ tone: "error", text: tr("That file isn't a Neptune export.") });
    }
  };

  const clearAll = () => {
    if (!confirm(tr("Delete your profile, collections and settings from this browser?"))) return;
    profileStore.reset();
    collectionsStore.reset();
    settingsStore.reset();
    setMsg({ tone: "info", text: tr("Local data cleared.") });
  };

  const set = (patch: Partial<typeof settings>) => settingsStore.set((s) => ({ ...s, ...patch }));

  return (
    <div className="max-w-3xl">
      <PageHeader title={tr("Settings")} />
      {msg && (
        <div className="mb-4">
          <Notice tone={msg.tone}>{msg.text}</Notice>
        </div>
      )}

      {accountsEnabled && <AccountSection onMessage={setMsg} />}

      <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">{tr("Appearance")}</h2>
      <div className="panel mb-8">
        <Row title={tr("Theme")}>
          <div className="inline-flex rounded-md border border-line bg-surface p-0.5">
            {(["dark", "light", "system"] as Theme[]).map((t) => (
              <button
                key={t}
                onClick={() => set({ theme: t })}
                className={`rounded px-3 py-1 text-[12px] font-medium capitalize ${settings.theme === t ? "bg-surface-2 text-fg shadow-sm" : "text-muted hover:text-fg"}`}
              >
                {tr(t === "dark" ? "Dark" : t === "light" ? "Light" : "System")}
              </button>
            ))}
          </div>
        </Row>
        <Row title={tr("Language")}>
          <div className="inline-flex rounded-md border border-line bg-surface p-0.5">
            {LANGS.map((l) => (
              <button
                key={l.value}
                onClick={() => setLang(l.value)}
                className={`rounded px-3 py-1 text-[12px] font-medium ${langPref() === l.value ? "bg-surface-2 text-fg shadow-sm" : "text-muted hover:text-fg"}`}
              >
                {l.value === "auto" ? tr("Auto") : l.label}
              </button>
            ))}
          </div>
        </Row>
        <Row title={tr("Accent color")}>
          <div className="flex flex-wrap gap-1.5">
            {ACCENTS.map((a) => (
              <button
                key={a.value}
                title={a.name}
                aria-label={a.name}
                onClick={() => set({ accent: a.value })}
                className="flex h-6 w-6 items-center justify-center rounded-full"
                style={{ background: a.value }}
              >
                {settings.accent.toLowerCase() === a.value && <Check size={12} color="#fff" strokeWidth={3} />}
              </button>
            ))}
            <input type="color" value={settings.accent} onChange={(e) => set({ accent: e.target.value })} className="h-6 w-8 cursor-pointer rounded border border-line bg-surface" aria-label={tr("Custom accent")} />
          </div>
        </Row>
        <Row title={tr("Results layout")}>
          <Select value={settings.layout} onChange={(e) => set({ layout: e.target.value as "list" | "grid" })} className="w-32">
            <option value="list">{tr("List")}</option>
            <option value="grid">{tr("Grid")}</option>
          </Select>
        </Row>
      </div>

      <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">{tr("Search")}</h2>
      <div className="panel mb-8">
        <Row title={tr("Default source")} hint={tr("Which site to search when you open a category.")}>
          <Select value={settings.defaultSource} onChange={(e) => set({ defaultSource: e.target.value as SourceFilter })} className="w-40">
            <option value="all">{tr("Both")}</option>
            <option value="modrinth">{tr("Modrinth")}</option>
            <option value="curseforge">{tr("CurseForge")}</option>
          </Select>
        </Row>
      </div>

      <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">{tr("Your data")}</h2>
      <div className="panel">
        <Row title={tr("Export")} hint={tr("Download your profile, collections and settings as JSON.")}>
          <button className="btn" onClick={exportData}>
            <Download size={14} /> {" "}{tr("Export")}</button>
        </Row>
        <Row title={tr("Import")} hint={tr("Restore from an export, e.g. on another device.")}>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) importData(f);
            }}
          />
          <button className="btn" onClick={() => fileRef.current?.click()}>
            <Upload size={14} /> {" "}{tr("Import")}</button>
        </Row>
        <Row title={tr("Clear local data")} hint={tr("Removes everything Neptune saved in this browser.")}>
          <button className="btn text-red-400" onClick={clearAll}>
            <Trash2 size={14} /> {" "}{tr("Clear")}</button>
        </Row>
      </div>
    </div>
  );
}

function AccountSection({ onMessage }: { onMessage: (m: { tone: "info" | "error"; text: string }) => void }) {
  const auth = useAuth();
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    if (!confirm(tr("Delete your Neptune account? Your synced profile and collections are deleted too. This can't be undone."))) return;
    setBusy(true);
    try {
      await deleteAccount();
      onMessage({ tone: "info", text: tr("Your account was deleted. Anything saved in this browser is still here until you clear it below.") });
    } catch (e) {
      onMessage({ tone: "error", text: e instanceof Error ? e.message : tr("Couldn't delete your account.") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">{tr("Account")}</h2>
      <div className="panel mb-8">
        {auth.status === "signed-in" ? (
          <>
            <Row title={auth.user?.email ?? tr("Signed in")} hint={tr("Signed in with {a}. Your profile, collections and settings sync to this account.", { a: signInMethods(auth.user).join(", ") || "email" })}>
              <button className="btn" onClick={() => signOut()}>
                {tr("Sign out")}</button>
            </Row>
            <Row title={tr("Delete account")} hint={tr("Removes your account and everything synced to it.")}>
              <button className="btn text-red-400" onClick={remove} disabled={busy}>
                <Trash2 size={14} /> {" "}{tr("Delete")}</button>
            </Row>
          </>
        ) : (
          <Row title={tr("Not signed in")} hint={tr("Sign in to keep your profile and collections on every device.")}>
            <Link to="/signin" className="btn btn-primary">
              {tr("Sign in")}</Link>
          </Row>
        )}
      </div>
    </>
  );
}
