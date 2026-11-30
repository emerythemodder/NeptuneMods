import {
  Check,
  Download,
  ExternalLink,
  Heart,
  RefreshCw,
  Search,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import {
  LOADER_LABEL,
  bridge,
  call,
  type ContentKind,
  type InstallSource,
} from "../bridge";
import { InstallPackButton } from "../components/InstallPackButton";
import { OptiFineResult } from "../components/OptiFineResult";
import {
  Empty,
  Notice,
  ProjectIcon,
  Select,
  SourceTag,
} from "../components/ui";
import { getModrinthCategories } from "../shared/api/modrinth";
import {
  SOURCE_LABELS,
  searchAll,
  sourcesFor,
  type SourceFilter,
} from "../shared/api/search";
import type { ContentType, Project, SortKey } from "../shared/api/types";
import { CONTENT, SORTS, labelize } from "../shared/lib/content";
import { formatCompact, timeAgo } from "../shared/lib/format";
import { useAsync } from "../shared/lib/useAsync";
import { go, instancesStore } from "../state";
import { tr } from "../shared/lib/i18n";

export const DISCOVER_TABS: {
  type: ContentType;
  kind?: ContentKind;
  label: string;
}[] = [
  { type: "modpacks", label: tr("Modpacks") },
  { type: "mods", kind: "mod", label: tr("Mods") },
  { type: "resourcepacks", kind: "resourcepack", label: tr("Resource packs") },
  { type: "shaders", kind: "shader", label: tr("Shaders") },
  { type: "bedrock-addons", label: tr("Bedrock add-ons") },
  { type: "bedrock-texturepacks", label: tr("Bedrock packs") },
  { type: "bedrock-maps", label: tr("Bedrock maps") },
];

type Status =
  | { state: "busy" }
  | { state: "done"; note: string }
  | { state: "error"; message: string; url?: string };

/** Install button for mods, packs and Bedrock content (modpacks use InstallPackButton). */
export function useContentInstall() {
  const [status, setStatus] = useState<Record<string, Status>>({});
  const install = async (
    p: Pick<Project, "source" | "id">,
    kind: ContentKind | undefined,
    instanceId: string | undefined,
    bedrock: boolean,
  ) => {
    const key = `${p.source}:${p.id}`;
    setStatus((s) => ({ ...s, [key]: { state: "busy" } }));
    try {
      if (bedrock) {
        await call(
          bridge.bedrock.install({
            source: p.source as InstallSource,
            projectId: p.id,
          }),
        );
        setStatus((s) => ({
          ...s,
          [key]: { state: "done", note: tr("Opened in Minecraft for Windows") },
        }));
      } else {
        if (!instanceId || !kind)
          throw new Error(tr("Pick an instance to install into."));
        const r = await call(
          bridge.content.install(instanceId, {
            source: p.source as InstallSource,
            projectId: p.id,
            kind,
          }),
        );
        const deps = r.installed.filter((x) => x.dependency).length;
        setStatus((s) => ({
          ...s,
          [key]: {
            state: "done",
            note: deps ? tr("Installed with {a} required", { a: deps }) : tr("Installed"),
          },
        }));
      }
    } catch (e) {
      const err = e as { message: string; url?: string };
      setStatus((s) => ({
        ...s,
        [key]: { state: "error", message: err.message, url: err.url },
      }));
    }
  };
  return { status, install };
}

export function Discover({
  initialType,
  initialInstanceId,
  initialQuery,
}: {
  initialType?: string;
  initialInstanceId?: string;
  initialQuery?: string;
}) {
  const instances = instancesStore.use() ?? [];
  const [tab, setTab] = useState(
    DISCOVER_TABS.find((t) => t.type === initialType) ??
      (initialInstanceId ? DISCOVER_TABS[1] : DISCOVER_TABS[0]),
  );
  const [instanceId, setInstanceId] = useState(initialInstanceId ?? "");
  const [source, setSource] = useState<SourceFilter>("all");
  const [input, setInput] = useState(initialQuery ?? "");
  const [query, setQuery] = useState(initialQuery ?? "");
  const [sort, setSort] = useState<SortKey>(
    initialQuery ? "relevance" : "downloads",
  );
  const [category, setCategory] = useState("");
  const [hideInstalled, setHideInstalled] = useState(false);
  const [page, setPage] = useState(1);
  const { status, install } = useContentInstall();

  useEffect(() => {
    if (!instanceId && instances[0]) setInstanceId(instances[0].id);
  }, [instances, instanceId]);

  const inst = instances.find((i) => i.id === instanceId);
  const bedrock = CONTENT[tab.type].edition === "bedrock";
  const modpacks = tab.type === "modpacks";
  const forInstance = !bedrock && !modpacks;
  // Quilt runs Fabric mods, so Quilt instances search Fabric's catalogue.
  const loader =
    tab.kind === "mod" && inst && inst.loader !== "vanilla"
      ? inst.loader === "quilt"
        ? "fabric"
        : inst.loader
      : "";
  const gameVersion = forInstance ? (inst?.mcVersion ?? "") : "";
  // Categories come from Modrinth, so picking one limits results to Modrinth.
  const effectiveSource: SourceFilter = category
    ? "modrinth"
    : source !== "all" && sourcesFor(tab.type).includes(source)
      ? source
      : "all";

  const categories = useAsync(
    () =>
      CONTENT[tab.type].modrinth
        ? getModrinthCategories(tab.type)
        : Promise.resolve([]),
    [tab.type],
  );
  const installed = useAsync(
    () =>
      forInstance && instanceId
        ? call(bridge.instances.installedProjects(instanceId))
        : Promise.resolve([]),
    [instanceId, forInstance, status],
  );
  const results = useAsync(
    () =>
      searchAll(
        { type: tab.type, query, gameVersion, loader, category, sort, page },
        effectiveSource,
      ),
    [
      tab.type,
      query,
      gameVersion,
      loader,
      category,
      sort,
      effectiveSource,
      page,
    ],
  );

  const installedSet = new Set(installed.data ?? []);
  const hits = (results.data?.hits ?? []).filter(
    (p) => !(hideInstalled && installedSet.has(`${p.source}:${p.id}`)),
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setPage(1);
    setQuery(input.trim());
    if (input.trim()) setSort("relevance");
  };
  const pickTab = (t: (typeof DISCOVER_TABS)[number]) => {
    setTab(t);
    setCategory("");
    setPage(1);
  };
  const open = (p: Project) =>
    go({
      name: "project",
      source: p.source,
      id: p.id,
      type: tab.type,
      instanceId: forInstance ? instanceId : undefined,
    });

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-[24px] font-semibold tracking-tight">{tr("Discover")}</h1>
        {forInstance && (
          <label className="flex items-center gap-2 text-[13px] text-muted">
            {tr("Installing into")}<Select
              value={instanceId}
              onChange={(e) => setInstanceId(e.target.value)}
              className="w-60"
              disabled={!instances.length}
            >
              {!instances.length && <option value="">{tr("No instances yet")}</option>}
              {instances.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({LOADER_LABEL[i.loader]} {i.mcVersion})
                </option>
              ))}
            </Select>
          </label>
        )}
      </div>

      <div className="mb-4 flex flex-wrap gap-1.5">
        {DISCOVER_TABS.map((t) => (
          <button
            key={t.type}
            onClick={() => pickTab(t)}
            className={`h-8 rounded-full border px-3.5 text-[13px] transition-colors ${
              tab.type === t.type
                ? "border-accent bg-accent text-accent-fg"
                : "border-line text-muted hover:border-line-strong hover:text-fg"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_200px]">
        <div className="min-w-0">
          <form onSubmit={submit} className="mb-3 flex gap-2">
            <div className="relative flex-1">
              <Search
                size={14}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint"
              />
              <input
                className="input h-9 pl-8"
                placeholder={tr("Search {a}", { a: tab.label.toLowerCase() })}
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
            </div>
            <button className="btn btn-primary h-9">{tr("Search")}</button>
          </form>

          <p className="mb-3 text-[12px] text-faint">
            {modpacks
              ? tr("Installing a modpack creates a new instance with everything it needs.")
              : bedrock
                ? tr("Installing opens the add-on in Minecraft for Windows (Bedrock), which imports it.")
                : inst
                  ? tr("Showing {a} for Minecraft {b}{c}.", { a: tab.label.toLowerCase(), b: inst.mcVersion, c: loader ? ` (${LOADER_LABEL[loader as keyof typeof LOADER_LABEL]})` : "" })
                  : tr("Create an instance in the Library to install Java content.")}
          </p>
          {tab.kind === "mod" &&
            inst?.loader === "vanilla" &&
            !/opti/i.test(query) && (
              <div className="mb-3">
                <Notice>
                  {tr("This is a Vanilla instance. Mods need a mod loader, so create a Fabric, Quilt, Forge or NeoForge instance.")}</Notice>
              </div>
            )}

          {tab.kind === "mod" && /opti/i.test(query) && (
            <div className="mb-2">
              <OptiFineResult inst={inst} />
            </div>
          )}

          {results.loading && !results.data ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="panel h-[88px] animate-pulse" />
              ))}
            </div>
          ) : !hits.length ? (
            <Empty title={tr("Nothing found")}>{tr("Try another search or filter.")}</Empty>
          ) : (
            <div className={`space-y-2 ${results.loading ? "opacity-60" : ""}`}>
              {hits.map((p) => {
                const st = status[`${p.source}:${p.id}`];
                const isInstalled = installedSet.has(`${p.source}:${p.id}`);
                return (
                  <div
                    key={`${p.source}:${p.id}`}
                    className="panel flex gap-4 p-4 hover:border-line-strong"
                  >
                    <button onClick={() => open(p)} className="shrink-0">
                      <ProjectIcon src={p.icon} alt="" size={60} />
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <button
                          onClick={() => open(p)}
                          className="truncate text-left font-semibold hover:text-accent"
                        >
                          {p.title}
                        </button>
                        <span className="text-[12px] text-faint">
                          {tr("by")}{" "}{p.author}
                        </span>
                        <SourceTag source={p.source} />
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[13px] text-muted">
                        {p.summary}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-faint">
                        <span className="flex items-center gap-1">
                          <Download size={11} /> {formatCompact(p.downloads)}
                        </span>
                        {p.follows != null && (
                          <span className="flex items-center gap-1">
                            <Heart size={11} /> {formatCompact(p.follows)}
                          </span>
                        )}
                        {p.updated && (
                          <span className="flex items-center gap-1">
                            <RefreshCw size={10} /> {timeAgo(p.updated)}
                          </span>
                        )}
                        {p.categories.slice(0, 3).map((c) => (
                          <span key={c} className="chip">
                            {labelize(c)}
                          </span>
                        ))}
                      </div>
                      {st?.state === "error" && (
                        <p className="mt-1.5 text-[12px] text-red-400">
                          {st.message}{" "}
                          {st.url && (
                            <button
                              className="inline-flex items-center gap-1 underline"
                              onClick={() => bridge.openUrl(st.url!)}
                            >
                              {tr("Open page")}{" "}<ExternalLink size={11} />
                            </button>
                          )}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-start">
                      {modpacks ? (
                        <InstallPackButton
                          source={p.source as InstallSource}
                          projectId={p.id}
                        />
                      ) : isInstalled || st?.state === "done" ? (
                        <span className="flex items-center gap-1 pt-1.5 text-[12px] text-emerald-500">
                          <Check size={14} />{" "}
                          {st?.state === "done" ? st.note : tr("Installed")}
                        </span>
                      ) : (
                        <button
                          className="btn"
                          disabled={
                            st?.state === "busy" ||
                            (!bedrock &&
                              (!inst ||
                                (tab.kind === "mod" &&
                                  inst.loader === "vanilla")))
                          }
                          onClick={() =>
                            install(p, tab.kind, instanceId, bedrock)
                          }
                        >
                          <Download size={14} />{" "}
                          {st?.state === "busy" ? tr("Installing…") : tr("Install")}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {results.data && results.data.pages > 1 && (
            <div className="mt-5 flex items-center justify-center gap-3">
              <button
                className="btn"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                {tr("Previous")}</button>
              <span className="num text-[13px] text-muted">{tr("Page")}{" "}{page}</span>
              <button
                className="btn"
                disabled={page >= results.data.pages}
                onClick={() => setPage(page + 1)}
              >
                {tr("Next")}</button>
            </div>
          )}
        </div>

        <aside className="space-y-5">
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
              {tr("Sort")}</p>
            <Select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
            >
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
              {tr("Source")}</p>
            <Select
              value={effectiveSource}
              onChange={(e) => setSource(e.target.value as SourceFilter)}
              disabled={Boolean(category)}
            >
              <option value="all">{tr("All sources")}</option>
              {sourcesFor(tab.type).map((s) => (
                <option key={s} value={s}>
                  {SOURCE_LABELS[s]}
                </option>
              ))}
            </Select>
          </div>
          {forInstance && (
            <label className="flex cursor-pointer items-center gap-2 text-[13px] text-muted">
              <input
                type="checkbox"
                checked={hideInstalled}
                onChange={(e) => setHideInstalled(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              {tr("Hide installed")}</label>
          )}
          {(categories.data?.length ?? 0) > 0 && (
            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
                {tr("Category")}</p>
              <div className="flex flex-wrap gap-1">
                {categories.data!.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      setCategory(category === c.id ? "" : c.id);
                      setPage(1);
                    }}
                    className={`rounded-md border px-2 py-0.5 text-[12px] ${category === c.id ? "border-accent bg-accent-soft text-fg" : "border-line text-muted hover:text-fg"}`}
                  >
                    {labelize(c.name)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
