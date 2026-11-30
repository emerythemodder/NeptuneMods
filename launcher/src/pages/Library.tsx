import { Box, FolderInput, Plus, Search } from "lucide-react";
import { useState } from "react";
import { LOADER_LABEL, bridge, call, type Instance } from "../bridge";
import { InstanceIcon } from "../components/InstanceIcon";
import { NewInstance } from "../components/NewInstance";
import { PlayButton } from "../components/PlayButton";
import { Empty, Notice, Select } from "../components/ui";
import { timeAgo } from "../shared/lib/format";
import { compareVersions } from "../shared/lib/versions";
import { formatPlayTime, go, instancesStore, refreshInstances } from "../state";
import { tr } from "../shared/lib/i18n";

type Sort = "played" | "name" | "version";
type Group = "none" | "loader" | "version";

const SORTERS: Record<Sort, (a: Instance, b: Instance) => number> = {
  played: (a, b) => (b.lastPlayed ?? b.created).localeCompare(a.lastPlayed ?? a.created),
  name: (a, b) => a.name.localeCompare(b.name),
  version: (a, b) => compareVersions(b.mcVersion, a.mcVersion),
};

export function Library() {
  const instances = instancesStore.use();
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("played");
  const [group, setGroup] = useState<Group>("none");
  const [error, setError] = useState("");

  const importPack = async () => {
    setError("");
    try {
      const r = await call(bridge.modpacks.import());
      await refreshInstances();
      if (r) go({ name: "instance", id: r.instance.id });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const q = query.trim().toLowerCase();
  const list = (instances ?? []).filter((i) => !q || i.name.toLowerCase().includes(q) || i.mcVersion.includes(q)).sort(SORTERS[sort]);
  const groups =
    group === "none"
      ? [["", list] as const]
      : [...new Set(list.map((i) => (group === "loader" ? LOADER_LABEL[i.loader] : i.mcVersion)))]
          .sort((a, b) => (group === "version" ? compareVersions(b, a) : a.localeCompare(b)))
          .map((g) => [g, list.filter((i) => (group === "loader" ? LOADER_LABEL[i.loader] : i.mcVersion) === g)] as const);

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-semibold tracking-tight">{tr("Library")}</h1>
        <div className="flex gap-2">
          <button className="btn" onClick={importPack}>
            <FolderInput size={14} /> {" "}{tr("Import modpack")}</button>
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            <Plus size={14} /> {" "}{tr("New instance")}</button>
        </div>
      </div>
      {error && (
        <div className="mb-4">
          <Notice tone="error">{error}</Notice>
        </div>
      )}

      <div className="mb-5 flex flex-wrap gap-2">
        <div className="relative min-w-56 flex-1">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
          <input className="input pl-8" placeholder={tr("Search instances")} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="w-44">
          <option value="played">{tr("Last played")}</option>
          <option value="name">{tr("Name")}</option>
          <option value="version">{tr("Game version")}</option>
        </Select>
        <Select value={group} onChange={(e) => setGroup(e.target.value as Group)} className="w-44">
          <option value="none">{tr("No grouping")}</option>
          <option value="loader">{tr("Group by loader")}</option>
          <option value="version">{tr("Group by version")}</option>
        </Select>
      </div>

      {instances === null ? null : instances.length === 0 ? (
        <Empty title={tr("No instances yet")} icon={<Box size={28} strokeWidth={1.5} />}>
          {tr("Create one, import a modpack file, or install a modpack from Discover.")}</Empty>
      ) : list.length === 0 ? (
        <Empty title={tr("No matches")}>{tr("Try another search.")}</Empty>
      ) : (
        <div className="space-y-6">
          {groups.map(([name, items]) => (
            <section key={name || "all"}>
              {name && (
                <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-faint">
                  {name} <span className="num ml-1">{items.length}</span>
                </h2>
              )}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((i) => (
                  <div key={i.id} className="panel group flex flex-col gap-3 p-4 hover:border-line-strong">
                    <button className="flex items-center gap-3 text-left" onClick={() => go({ name: "instance", id: i.id })}>
                      <InstanceIcon inst={i} size={48} />
                      <div className="min-w-0">
                        <div className="truncate font-semibold group-hover:text-accent">{i.name}</div>
                        <div className="text-[12px] text-muted">
                          {LOADER_LABEL[i.loader]} {i.mcVersion}
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center justify-between border-t border-line pt-3">
                      <span className="text-[11px] text-faint">
                        {i.lastPlayed ? tr("Played {a}", { a: timeAgo(i.lastPlayed) }) : tr("Never played")}
                        {i.playTimeMs ? ` · ${formatPlayTime(i.playTimeMs)}` : ""}
                      </span>
                      <PlayButton id={i.id} onNeedAccount={() => go({ name: "accounts" })} />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      {creating && (
        <NewInstance
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            go({ name: "instance", id });
          }}
        />
      )}
    </div>
  );
}
