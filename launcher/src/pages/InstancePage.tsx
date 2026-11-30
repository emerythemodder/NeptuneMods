import { ArrowUpCircle, Clock, Compass, FilePlus, Package, FolderOpen, Globe, RefreshCw, Search, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LOADER_LABEL, bridge, call, type ContentFile, type ContentKind, type Update } from "../bridge";
import { InstanceIcon } from "../components/InstanceIcon";
import { PlayButton } from "../components/PlayButton";
import { Empty, Notice, ProjectIcon } from "../components/ui";
import { timeAgo } from "../shared/lib/format";
import { useAsync } from "../shared/lib/useAsync";
import { formatPlayTime, go, instancesStore, launchErrorStore, logsStore, refreshInstances, replace, runningStore, settingsStore, type View } from "../state";
import { tr } from "../shared/lib/i18n";

type Tab = NonNullable<Extract<View, { name: "instance" }>["tab"]>;
const KIND_LABEL: Record<ContentKind, string> = { mod: tr("Mod"), resourcepack: tr("Resource pack"), shader: tr("Shader") };

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className="switch"
    />
  );
}

function ContentTab({ id }: { id: string }) {
  const [content, setContent] = useState<ContentFile[] | null>(null);
  const [updates, setUpdates] = useState<Record<string, Update> | null>(null);
  const [checking, setChecking] = useState(false);
  const [updating, setUpdating] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<"all" | ContentKind>("all");
  const [query, setQuery] = useState("");
  const [msg, setMsg] = useState("");

  const load = () => call(bridge.instances.content(id)).then(setContent, () => setContent([]));
  const check = async () => {
    setChecking(true);
    try {
      setUpdates(await call(bridge.updates.check(id)));
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setChecking(false);
    }
  };
  useEffect(() => {
    load();
    check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const act = async (p: Promise<unknown>) => {
    setMsg("");
    try {
      await p;
    } catch (e) {
      setMsg((e as Error).message);
    }
    await load();
  };

  const update = async (file: string) => {
    const u = updates?.[file];
    if (!u) return;
    setUpdating((s) => new Set(s).add(file));
    await act(call(bridge.updates.apply(id, u)));
    setUpdates((s) => {
      const next = { ...s };
      delete next[file];
      return next;
    });
    setUpdating((s) => {
      const next = new Set(s);
      next.delete(file);
      return next;
    });
  };
  const updateAll = async () => {
    for (const file of Object.keys(updates ?? {})) await update(file);
  };

  const q = query.trim().toLowerCase();
  const shown = (content ?? []).filter((c) => (filter === "all" || c.kind === filter) && (!q || (c.title ?? c.base).toLowerCase().includes(q)));
  const updateCount = Object.keys(updates ?? {}).length;
  const counts = (k: ContentKind) => (content ?? []).filter((c) => c.kind === k).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
          <input className="input pl-8" placeholder={tr("Search {a} projects", { a: content?.length ?? 0 })} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <button className="btn" onClick={() => act(call(bridge.instances.addFiles(id)))}>
          <FilePlus size={14} /> {" "}{tr("Add files")}</button>

        <button className="btn btn-primary" onClick={() => go({ name: "discover", instanceId: id })}>
          <Compass size={14} /> {" "}{tr("Browse content")}</button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1">
          {(["all", "mod", "resourcepack", "shader"] as const).map((k) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`h-7 rounded-full border px-3 text-[12px] ${filter === k ? "border-accent bg-accent-soft text-fg" : "border-line text-muted hover:text-fg"}`}
            >
              {k === "all" ? tr("All") : `${KIND_LABEL[k]}s`}
              {k !== "all" && counts(k) > 0 && <span className="num ml-1 text-faint">{counts(k)}</span>}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {updateCount > 0 && (
            <button className="btn btn-primary" onClick={updateAll} disabled={updating.size > 0}>
              <ArrowUpCircle size={14} /> {" "}{tr("Update all (")}{updateCount})
            </button>
          )}
          <button className="btn btn-ghost" onClick={check} disabled={checking}>
            <RefreshCw size={13} className={checking ? "animate-spin" : ""} /> {checking ? tr("Checking…") : tr("Check for updates")}
          </button>
        </div>
      </div>

      {msg && <Notice tone="error">{msg}</Notice>}

      {content === null ? (
        <div className="panel h-40 animate-pulse" />
      ) : content.length === 0 ? (
        <Empty title={tr("Nothing installed yet")}>{tr("Browse content to add mods, resource packs and shaders, or add files you already have.")}</Empty>
      ) : shown.length === 0 ? (
        <Empty title={tr("No matches")} />
      ) : (
        <div className="panel divide-y divide-line">
          {shown.map((c) => {
            const u = updates?.[c.file];
            return (
              <div key={`${c.kind}/${c.file}`} className="flex items-center gap-3 px-4 py-2.5">
                <div className={c.enabled ? "" : "opacity-40"}>
                  <ProjectIcon src={c.icon ?? null} alt="" size={36} />
                </div>
                <div className={`min-w-0 flex-1 ${c.enabled ? "" : "opacity-50"}`}>
                  <div className="truncate text-[13px] font-medium">{c.title ?? c.base}</div>
                  <div className="truncate text-[11px] text-faint">
                    {KIND_LABEL[c.kind]} · {c.versionName ? `${c.versionName} · ` : ""}
                    {c.base}
                  </div>
                </div>
                {u && (
                  <button className="btn h-7 px-2 text-[12px] text-accent" onClick={() => update(c.file)} disabled={updating.has(c.file)} title={tr("Update to {a}", { a: u.versionName })}>
                    <ArrowUpCircle size={13} /> {updating.has(c.file) ? tr("Updating…") : u.versionName}
                  </button>
                )}
                <Switch on={c.enabled} label={c.enabled ? tr("Turn off {a}", { a: c.title ?? c.base }) : tr("Turn on {a}", { a: c.title ?? c.base })} onChange={(v) => act(call(bridge.instances.toggle(id, c.kind, c.file, v)))} />
                <button className="btn btn-ghost btn-icon" aria-label={tr("Remove {a}", { a: c.title ?? c.base })} onClick={() => act(call(bridge.instances.removeContent(id, c.kind, c.file)))}>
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

function WorldsTab({ id }: { id: string }) {
  const worlds = useAsync(() => call(bridge.instances.worlds(id)), [id]);
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button className="btn" onClick={() => call(bridge.instances.openWorlds(id))}>
          <FolderOpen size={14} /> {" "}{tr("Open saves folder")}</button>
      </div>
      {worlds.loading ? (
        <div className="panel h-24 animate-pulse" />
      ) : !worlds.data?.length ? (
        <Empty title={tr("No worlds yet")} icon={<Globe size={26} strokeWidth={1.5} />}>
          {tr("Worlds you create in this instance show up here.")}</Empty>
      ) : (
        <div className="panel divide-y divide-line">
          {worlds.data.map((w) => (
            <div key={w.name} className="flex items-center gap-3 px-4 py-3">
              <Globe size={18} className="text-faint" />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{w.name}</div>
                <div className="text-[11px] text-faint">{tr("Played")}{" "}{timeAgo(w.lastPlayed)}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LogView({ lines }: { lines: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 80) el.scrollTop = el.scrollHeight;
  }, [lines.length]);
  if (!lines.length) return <Empty title={tr("No log yet")}>{tr("Press Play and the game's output appears here.")}</Empty>;
  return (
    <div ref={ref} className="panel h-[480px] overflow-auto p-3 font-mono text-[11.5px] leading-relaxed">
      {lines.map((l, i) => (
        <div key={i} className={/\/(ERROR|FATAL)\]|Exception/.test(l) ? "text-red-400" : /\/WARN\]/.test(l) ? "text-amber-400" : "text-muted"}>
          {l}
        </div>
      ))}
    </div>
  );
}

function SettingsTab({ id }: { id: string }) {
  const inst = instancesStore.use()?.find((i) => i.id === id)!;
  const [name, setName] = useState(inst.name);
  const [gb, setGb] = useState(inst.memoryMb / 1024);
  const [msg, setMsg] = useState<{ tone: "info" | "error"; text: string } | null>(null);

  const save = async () => {
    try {
      await call(bridge.instances.update(id, { name, memoryMb: gb * 1024 }));
      await refreshInstances();
      setMsg({ tone: "info", text: tr("Saved.") });
    } catch (e) {
      setMsg({ tone: "error", text: (e as Error).message });
    }
  };
  const remove = async () => {
    if (!confirm(tr("Delete \"{a}\"? Its worlds, mods and settings are deleted too.", { a: inst.name }))) return;
    try {
      await call(bridge.instances.delete(id));
      await refreshInstances();
      go({ name: "library" });
    } catch (e) {
      setMsg({ tone: "error", text: (e as Error).message });
    }
  };

  return (
    <div className="max-w-xl space-y-4">
      <div className="panel space-y-4 p-5">
        <label className="block">
          <span className="label">{tr("Name")}</span>
          <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block">
          <span className="label flex justify-between">
            {tr("Memory")}{" "}<span className="num text-fg">{gb} {" "}{tr("GB")}</span>
          </span>
          <input type="range" min={2} max={16} value={gb} onChange={(e) => setGb(Number(e.target.value))} className="w-full accent-[var(--accent)]" />
        </label>
        <div className="grid grid-cols-2 gap-3 text-[13px]">
          <div>
            <div className="label">{tr("Game version")}</div>
            <div>{inst.mcVersion}</div>
          </div>
          <div>
            <div className="label">{tr("Mod loader")}</div>
            <div>
              {LOADER_LABEL[inst.loader]} {inst.loaderVersion ?? ""}
            </div>
          </div>
          {inst.optifine && (
            <div className="col-span-2 flex items-center justify-between gap-2">
              <div>
                <div className="label">{tr("OptiFine")}</div>
                <div>{inst.optifine.edition.replace(/_/g, " ")}</div>
              </div>
              <button className="btn" onClick={() => call(bridge.optifine.remove(id)).then(refreshInstances, (e) => setMsg({ tone: "error", text: e.message }))}>
                {tr("Remove OptiFine")}</button>
            </div>
          )}
          {inst.pack && (
            <div className="col-span-2">
              <div className="label">{tr("Modpack")}</div>
              <div>
                {tr("Installed from")}{" "}{inst.pack.source === "modrinth" ? tr("Modrinth") : tr("CurseForge")}{tr(", version")}{" "}{inst.pack.versionName}
              </div>
            </div>
          )}
        </div>
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        <div className="flex justify-end">
          <button className="btn btn-primary" onClick={save}>
            {tr("Save")}</button>
        </div>
      </div>
      <div className="panel flex items-center justify-between gap-3 p-5">
        <div>
          <div className="font-medium">{tr("Share as a modpack")}</div>
          <div className="text-[12px] text-muted">{tr("Saves a .neptunepack file. Anyone with Neptune can open it to get this exact setup.")}</div>
        </div>
        <button
          className="btn"
          onClick={() =>
            call(bridge.modpacks.export(id)).then(
              (file) => file && setMsg({ tone: "info", text: tr("Saved {a}", { a: file }) }),
              (e) => setMsg({ tone: "error", text: e.message }),
            )
          }
        >
          <Package size={14} /> {" "}{tr("Export .neptunepack")}</button>
      </div>
      <div className="panel flex items-center justify-between gap-3 p-5">
        <div>
          <div className="font-medium">{tr("Delete instance")}</div>
          <div className="text-[12px] text-muted">{tr("Removes its worlds, mods and settings from this computer.")}</div>
        </div>
        <button className="btn text-red-400" onClick={remove}>
          <Trash2 size={14} /> {" "}{tr("Delete")}</button>
      </div>
    </div>
  );
}

export function InstancePage({ id, tab = "content" }: { id: string; tab?: Tab }) {
  const inst = instancesStore.use()?.find((i) => i.id === id);
  const running = runningStore.use()[id];
  const error = launchErrorStore.use()[id];
  const logs = logsStore.use()[id] ?? [];
  const settings = settingsStore.use();
  const setTab = (t: Tab) => replace({ name: "instance", id, tab: t });

  useEffect(() => {
    if (running && settings.openLogsOnLaunch) setTab("logs");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  if (!inst) return <Empty title={tr("Instance not found")}>{tr("It may have been deleted.")}</Empty>;

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-4">
        <InstanceIcon inst={inst} size={64} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[24px] font-semibold tracking-tight">{inst.name}</h1>
          <p className="flex flex-wrap items-center gap-x-3 text-[13px] text-muted">
            <span>
              {LOADER_LABEL[inst.loader]} {inst.mcVersion}
              {inst.optifine && tr(" + OptiFine {a}", { a: inst.optifine.edition.replace(/_/g, " ") })}
            </span>
            <span className="flex items-center gap-1">
              <Clock size={12} /> {formatPlayTime(inst.playTimeMs)}
            </span>
            <span>{inst.lastPlayed ? tr("Last played {a}", { a: timeAgo(inst.lastPlayed) }) : tr("Never played")}</span>
          </p>
        </div>
        <button className="btn h-10" onClick={() => call(bridge.instances.open(id))} title={tr("Open instance folder")}>
          <FolderOpen size={15} />
        </button>
        <PlayButton id={id} big onNeedAccount={() => go({ name: "accounts" })} />
      </div>

      {error && (
        <div className="mb-4">
          <Notice tone="error">
            {error.message}
            {error.code === "no-account" && (
              <button className="ml-2 underline" onClick={() => go({ name: "accounts" })}>
                {tr("Sign in")}</button>
            )}
          </Notice>
        </div>
      )}

      <div className="mb-4 flex gap-1 rounded-lg border border-line bg-surface p-1">
        {(["content", "worlds", "logs", "settings"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-md px-3 py-1.5 text-[13px] capitalize transition-colors ${tab === t ? "bg-surface-2 font-medium text-fg" : "text-muted hover:text-fg"}`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "content" && <ContentTab id={id} />}
      {tab === "worlds" && <WorldsTab id={id} />}
      {tab === "logs" && <LogView lines={logs} />}
      {tab === "settings" && <SettingsTab key={inst.name + inst.memoryMb} id={id} />}
    </div>
  );
}
