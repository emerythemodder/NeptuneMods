import { Check, Download, ExternalLink, Heart, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { LOADER_LABEL, bridge, type InstallSource } from "../bridge";
import { InstallPackButton } from "../components/InstallPackButton";
import { Empty, Notice, ProjectIcon, Select, SourceTag } from "../components/ui";
import { getProject, getVersions } from "../shared/api/search";
import type { ContentType, Source } from "../shared/api/types";
import { CONTENT, labelize, loaderLabel } from "../shared/lib/content";
import { formatCompact, formatDate, timeAgo } from "../shared/lib/format";
import { useAsync } from "../shared/lib/useAsync";
import { releasesDesc } from "../shared/lib/versions";
import { instancesStore } from "../state";
import { DISCOVER_TABS, useContentInstall } from "./Discover";
import { tr } from "../shared/lib/i18n";

export function ProjectView({ source, id, type, instanceId: initialInstance }: { source: Source; id: string; type: string; instanceId?: string }) {
  const project = useAsync(() => getProject(source, id), [source, id]);
  const versions = useAsync(() => (project.data ? getVersions(project.data) : Promise.resolve([])), [project.data]);
  const instances = instancesStore.use() ?? [];
  const [instanceId, setInstanceId] = useState(initialInstance ?? "");
  const [tab, setTab] = useState<"description" | "versions" | "gallery">("description");
  const { status, install } = useContentInstall();

  useEffect(() => {
    if (!instanceId && instances[0]) setInstanceId(instances[0].id);
  }, [instances, instanceId]);

  if (project.loading) return <div className="panel h-48 animate-pulse" />;
  if (project.error || !project.data) return <Empty title={tr("Couldn't load this project")}>{project.error}</Empty>;
  const p = project.data;
  const contentType = (p.type || type) as ContentType;
  const modpack = contentType === "modpacks";
  const bedrock = CONTENT[contentType]?.edition === "bedrock";
  const kind = DISCOVER_TABS.find((t) => t.type === contentType)?.kind;
  const inst = instances.find((i) => i.id === instanceId);
  const st = status[`${p.source}:${p.id}`];
  const gameVersions = releasesDesc(p.gameVersions);

  return (
    <div>
      <div className="relative overflow-hidden rounded-2xl border border-line bg-surface">
        {p.icon && <img src={p.icon} alt="" className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-20 blur-3xl" />}
        <div className="relative flex flex-wrap items-start gap-5 p-6">
          <ProjectIcon src={p.icon} alt="" size={88} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h1 className="text-[26px] font-semibold tracking-tight">{p.title}</h1>
              <SourceTag source={p.source} />
            </div>
            <p className="text-[13px] text-muted">
              {tr("by")}{" "}{p.author} · {CONTENT[contentType]?.singular ?? "project"}
            </p>
            <p className="mt-2 max-w-2xl text-[14px] text-muted">{p.summary}</p>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-faint">
              <span className="flex items-center gap-1">
                <Download size={12} /> {formatCompact(p.downloads)} {" "}{tr("downloads")}</span>
              {p.follows != null && (
                <span className="flex items-center gap-1">
                  <Heart size={12} /> {formatCompact(p.follows)}
                </span>
              )}
              <span className="flex items-center gap-1">
                <RefreshCw size={11} /> {" "}{tr("Updated")}{" "}{timeAgo(p.updated)}
              </span>
              {gameVersions.length > 0 && <span>{gameVersions.length > 1 ? `${gameVersions[gameVersions.length - 1]} – ${gameVersions[0]}` : gameVersions[0]}</span>}
              {p.loaders.length > 0 && <span>{p.loaders.map(loaderLabel).join(", ")}</span>}
            </div>
          </div>

          <div className="flex w-full flex-col items-stretch gap-2 sm:w-64">
            {modpack ? (
              <InstallPackButton source={p.source as InstallSource} projectId={p.id} label={tr("Install modpack")} />
            ) : (
              <>
                {!bedrock && (
                  <Select value={instanceId} onChange={(e) => setInstanceId(e.target.value)} disabled={!instances.length}>
                    {!instances.length && <option value="">{tr("No instances yet")}</option>}
                    {instances.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} ({LOADER_LABEL[i.loader]} {i.mcVersion})
                      </option>
                    ))}
                  </Select>
                )}
                {st?.state === "done" ? (
                  <span className="flex items-center justify-center gap-1 py-1.5 text-[13px] text-emerald-500">
                    <Check size={15} /> {st.note}
                  </span>
                ) : (
                  <button
                    className="btn btn-primary h-9"
                    disabled={st?.state === "busy" || (!bedrock && (!inst || (kind === "mod" && inst.loader === "vanilla")))}
                    onClick={() => install(p, kind, instanceId, bedrock)}
                  >
                    <Download size={15} /> {st?.state === "busy" ? tr("Installing…") : bedrock ? tr("Install in Bedrock") : tr("Install")}
                  </button>
                )}
                {st?.state === "error" && <Notice tone="error">{st.message}</Notice>}
              </>
            )}
            <button className="btn" onClick={() => bridge.openUrl(p.url)}>
              {tr("Open on")}{" "}{p.source === "neptune" ? tr("GitHub") : p.source === "modrinth" ? tr("Modrinth") : tr("CurseForge")} <ExternalLink size={12} />
            </button>
          </div>
        </div>
      </div>

      <div className="mb-5 mt-5 flex gap-1 border-b border-line">
        {(["description", "versions", "gallery"] as const)
          .filter((t) => t !== "gallery" || p.gallery.length > 0)
          .map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`-mb-px border-b-2 px-3 py-2 text-[13px] capitalize ${tab === t ? "border-accent font-medium text-fg" : "border-transparent text-muted hover:text-fg"}`}
            >
              {t}
              {t === "versions" && versions.data ? <span className="num ml-1.5 text-faint">{versions.data.length}</span> : null}
            </button>
          ))}
      </div>

      {tab === "description" &&
        (p.bodyHtml ? <article className="prose-body max-w-3xl" dangerouslySetInnerHTML={{ __html: p.bodyHtml }} /> : <p className="text-muted">{p.summary}</p>)}

      {tab === "versions" &&
        (versions.loading ? (
          <div className="panel h-40 animate-pulse" />
        ) : !versions.data?.length ? (
          <Empty title={tr("No files published")} />
        ) : (
          <div className="panel divide-y divide-line">
            {versions.data.slice(0, 60).map((v) => (
              <div key={v.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <span
                  className={`chip bg-transparent capitalize ${v.channel === "release" ? "border-emerald-500/30 text-emerald-500" : v.channel === "beta" ? "border-amber-500/30 text-amber-500" : "border-red-400/30 text-red-400"}`}
                >
                  {v.channel}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium">{v.name}</div>
                  <div className="text-[11px] text-faint">
                    {[v.loaders.map(loaderLabel).join(", "), releasesDesc(v.gameVersions).slice(0, 4).join(", "), formatDate(v.date), tr("{a} downloads", { a: formatCompact(v.downloads) })]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ))}

      {tab === "gallery" && (
        <div className="grid gap-3 sm:grid-cols-2">
          {p.gallery.map((g) => (
            <figure key={g.url} className="panel overflow-hidden">
              <img src={g.thumb} alt={g.title} loading="lazy" className="aspect-video w-full object-cover" />
              {g.title && <figcaption className="px-3 py-2 text-[13px]">{g.title}</figcaption>}
            </figure>
          ))}
        </div>
      )}

      {p.categories.length > 0 && (
        <div className="mt-6 flex flex-wrap gap-1">
          {p.categories.map((c) => (
            <span key={c} className="chip">
              {labelize(c)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
