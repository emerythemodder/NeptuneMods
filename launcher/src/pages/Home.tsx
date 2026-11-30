import { ArrowRight, Download, Heart, Plus } from "lucide-react";
import { useState } from "react";
import { LOADER_LABEL } from "../bridge";
import { InstallPackButton } from "../components/InstallPackButton";
import { InstanceIcon } from "../components/InstanceIcon";
import { NewInstance } from "../components/NewInstance";
import { PlayButton } from "../components/PlayButton";
import { ProjectIcon } from "../components/ui";
import { searchAll } from "../shared/api/search";
import type { InstallSource } from "../bridge";
import { formatCompact, timeAgo } from "../shared/lib/format";
import { useAsync } from "../shared/lib/useAsync";
import { formatPlayTime, go, instancesStore } from "../state";
import { tr } from "../shared/lib/i18n";

function JumpIn() {
  const instances = instancesStore.use();
  const [creating, setCreating] = useState(false);
  if (instances === null) return null;
  const recent = [...instances].sort((a, b) => (b.lastPlayed ?? b.created).localeCompare(a.lastPlayed ?? a.created)).slice(0, 5);

  return (
    <section>
      <h2 className="mb-3 text-[18px] font-semibold tracking-tight">{tr("Jump in")}</h2>
      {recent.length === 0 ? (
        <div className="panel flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <p className="font-semibold">{tr("Welcome to Neptune")}</p>
            <p className="text-[13px] text-muted">{tr("Make an instance, or install a modpack below to get started.")}</p>
          </div>
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            <Plus size={14} /> {" "}{tr("New instance")}</button>
        </div>
      ) : (
        <div className="space-y-2">
          {recent.map((i) => (
            <div key={i.id} className="panel flex items-center gap-3 p-3 hover:border-line-strong">
              <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => go({ name: "instance", id: i.id })}>
                <InstanceIcon inst={i} size={44} />
                <div className="min-w-0">
                  <div className="truncate font-semibold">{i.name}</div>
                  <div className="text-[12px] text-muted">
                    {LOADER_LABEL[i.loader]} {i.mcVersion} · {i.lastPlayed ? timeAgo(i.lastPlayed) : tr("Never played")}
                    {i.playTimeMs ? ` · ${formatPlayTime(i.playTimeMs)}` : ""}
                  </div>
                </div>
              </button>
              <PlayButton id={i.id} onNeedAccount={() => go({ name: "accounts" })} />
            </div>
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
    </section>
  );
}

function PopularModpacks() {
  const res = useAsync(() => searchAll({ type: "modpacks", query: "", gameVersion: "", loader: "", category: "", sort: "follows", page: 1 }, "modrinth"), []);
  const packs = res.data?.hits.slice(0, 6) ?? [];
  return (
    <section>
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-[18px] font-semibold tracking-tight">{tr("Popular modpacks")}</h2>
        <button className="flex items-center gap-1 text-[13px] text-muted hover:text-accent" onClick={() => go({ name: "discover", type: "modpacks" })}>
          {tr("Browse all")}{" "}<ArrowRight size={13} />
        </button>
      </div>
      {res.loading ? (
        <div className="grid gap-3 md:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="panel h-28 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {packs.map((p) => (
            <div key={p.id} className="panel flex gap-3 p-4">
              <button onClick={() => go({ name: "project", source: p.source, id: p.id, type: "modpacks" })}>
                <ProjectIcon src={p.icon} alt="" size={56} />
              </button>
              <div className="min-w-0 flex-1">
                <button className="block truncate text-left font-semibold hover:text-accent" onClick={() => go({ name: "project", source: p.source, id: p.id, type: "modpacks" })}>
                  {p.title}
                </button>
                <p className="line-clamp-2 text-[12px] text-muted">{p.summary}</p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-3 text-[11px] text-faint">
                    <span className="flex items-center gap-1">
                      <Download size={11} /> {formatCompact(p.downloads)}
                    </span>
                    {p.follows != null && (
                      <span className="flex items-center gap-1">
                        <Heart size={11} /> {formatCompact(p.follows)}
                      </span>
                    )}
                  </span>
                  <InstallPackButton source={p.source as InstallSource} projectId={p.id} />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function Home() {
  return (
    <div className="space-y-10">
      <JumpIn />
      <PopularModpacks />
    </div>
  );
}
