import { CONTENT } from "../lib/content";
import { renderMarkdown } from "../lib/html";
import { getCurseForgeCategories } from "./curseforge";
import { getJson } from "./http";
import { getModrinthCategories } from "./modrinth";
import type { Category, ContentType, Project, ProjectDetail, ProjectLink, ProjectVersion, SearchParams, SourceResult } from "./types";
import { hostedDescription, hostedRegistry } from "./uploads";
import { tr } from "../lib/i18n";

// Neptune projects come from two places: registry/projects.json in the site's repo (the build
// turns it into ./registry.json with GitHub release data), and uploads stored in Supabase
// (see ./uploads). Both end up in the same shape.

interface RegistryVersion {
  id: string;
  name: string;
  tag: string;
  date: string;
  channel: "release" | "beta" | "alpha";
  downloads: number;
  gameVersions?: string[];
  /** Only uploads record loaders per file; GitHub releases use the project's. */
  loaders?: string[];
  fileName: string;
  downloadUrl: string | null;
  pageUrl: string;
  filePath?: string;
  changelog?: string;
}

export interface RegistryProject {
  slug: string;
  title: string;
  summary: string;
  type: ContentType;
  repo: string;
  loaders: string[];
  gameVersions: string[];
  categories: string[];
  icon: string | null;
  links: Partial<Record<"website" | "discord" | "wiki" | "donate", string>>;
  author: string;
  submittedBy: string;
  downloads: number;
  stars: number;
  created: string;
  updated: string;
  license: string | null;
  issues?: string | null;
  defaultBranch?: string;
  body: string;
  versions: RegistryVersion[];
  /** Set for projects uploaded to Neptune. */
  hosted?: { id: string; source: string | null };
}

export function loadRegistry(): Promise<RegistryProject[]> {
  const github = getJson<{ projects: RegistryProject[] }>("./registry.json")
    .then((r) => r.projects)
    .catch(() => [] as RegistryProject[]);
  return Promise.all([github, hostedRegistry()]).then(([listed, uploaded]) => {
    // A listed GitHub project keeps its URL name if an upload uses the same one.
    const taken = new Set(listed.map((r) => r.slug));
    return [...listed, ...uploaded.filter((r) => !taken.has(r.slug))];
  });
}

const repoUrl = (repo: string) => `https://github.com/${repo}`;
const pageUrl = (slug: string) => (typeof location === "undefined" ? "" : `${location.origin}${location.pathname}#/project/neptune/${slug}`);

export function toProject(r: RegistryProject): Project {
  return {
    source: "neptune",
    id: r.slug,
    slug: r.slug,
    title: r.title,
    summary: r.summary,
    icon: r.icon,
    author: r.author || r.repo.split("/")[0],
    downloads: r.downloads,
    follows: r.hosted ? null : r.stars,
    updated: r.updated,
    created: r.created,
    categories: r.categories,
    loaders: r.loaders,
    gameVersions: r.gameVersions,
    url: r.repo ? repoUrl(r.repo) : pageUrl(r.slug),
    type: r.type,
  };
}

function score(r: RegistryProject, q: string): number {
  const t = r.title.toLowerCase();
  if (t === q) return 100;
  if (t.startsWith(q)) return 50;
  if (t.includes(q)) return 30;
  if (r.slug.includes(q) || r.author?.toLowerCase().includes(q)) return 20;
  if (r.summary.toLowerCase().includes(q)) return 10;
  return 0;
}

const time = (s: string) => new Date(s).getTime() || 0;

/** Packs made for Bedrock's Vibrant Visuals graphics say so in their name, summary or tags. */
const VIBRANT = /vibrant[\s-]*visuals/i;

export async function searchNeptune(p: SearchParams, limit: number): Promise<SourceResult> {
  const q = p.query.trim().toLowerCase();
  let list = (await loadRegistry()).filter(
    (r) =>
      r.type === p.type &&
      (!p.gameVersion || r.gameVersions.includes(p.gameVersion)) &&
      (!p.loader || r.loaders.includes(p.loader)) &&
      (!p.category || r.categories.includes(p.category)) &&
      (!p.vibrant || VIBRANT.test(`${r.title} ${r.summary} ${r.categories.join(" ")}`)) &&
      (!q || score(r, q) > 0),
  );
  const by: Record<SearchParams["sort"], (a: RegistryProject, b: RegistryProject) => number> = {
    relevance: (a, b) => (q ? score(b, q) - score(a, q) : 0) || b.downloads - a.downloads,
    downloads: (a, b) => b.downloads - a.downloads,
    follows: (a, b) => b.stars - a.stars,
    newest: (a, b) => time(b.created) - time(a.created),
    updated: (a, b) => time(b.updated) - time(a.updated),
  };
  list = [...list].sort(by[p.sort]);
  const start = (p.page - 1) * limit;
  return { hits: list.slice(start, start + limit).map(toProject), total: list.length };
}

async function find(slug: string): Promise<RegistryProject> {
  const r = (await loadRegistry()).find((x) => x.slug === slug);
  if (!r) throw new Error(tr("This project isn't on Neptune (or hasn't been approved yet)."));
  return r;
}

const LINK_LABELS = { website: tr("Website"), discord: "Discord", wiki: tr("Wiki"), donate: tr("Donate") } as const;

export async function getNeptuneProject(slug: string): Promise<ProjectDetail> {
  const r = await find(slug);
  const links: ProjectLink[] = r.hosted
    ? r.hosted.source
      ? [{ label: tr("Source code"), url: r.hosted.source }]
      : []
    : [
        { label: "GitHub", url: repoUrl(r.repo) },
        { label: tr("Releases"), url: `${repoUrl(r.repo)}/releases` },
      ];
  if (r.issues) links.push({ label: tr("Issues"), url: r.issues });
  for (const [k, label] of Object.entries(LINK_LABELS)) {
    const url = r.links?.[k as keyof typeof LINK_LABELS];
    if (url) links.push({ label, url });
  }
  const body = r.hosted ? await hostedDescription(r.hosted.id) : r.body;
  return {
    ...toProject(r),
    bodyHtml: body ? renderMarkdown(body, r.hosted ? undefined : { repo: r.repo, branch: r.defaultBranch || "HEAD" }) : "",
    gallery: [],
    links,
    license: r.license,
    hosted: !!r.hosted,
  };
}

export async function getNeptuneVersions(slug: string): Promise<ProjectVersion[]> {
  const r = await find(slug);
  const page = pageUrl(r.slug);
  return r.versions.map((v) => ({
    id: v.id,
    name: v.name,
    versionNumber: v.tag,
    date: v.date,
    downloads: v.downloads,
    // Only what the release name or tag states; loaders rarely differ between releases.
    gameVersions: v.gameVersions ?? [],
    loaders: v.loaders?.length ? v.loaders : r.loaders,
    channel: v.channel,
    fileName: v.fileName,
    downloadUrl: v.downloadUrl,
    pageUrl: v.pageUrl || page,
    filePath: v.filePath,
    changelog: v.changelog,
  }));
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32);

/**
 * Neptune borrows category lists so the filters line up with the other sites:
 * Modrinth's for Java, and CurseForge's Bedrock ones (as slugs) for Bedrock.
 */
export async function getNeptuneCategories(type: ContentType): Promise<Category[]> {
  if (CONTENT[type].edition === "bedrock") {
    const cats = await getCurseForgeCategories(type);
    return [...new Map(cats.map((c) => [slug(c.name), { id: slug(c.name), name: c.name }])).values()];
  }
  return getModrinthCategories(type === "worlds" ? "mods" : type);
}

export async function neptuneProjectsBy(githubUser: string): Promise<Project[]> {
  const u = githubUser.toLowerCase();
  return (await loadRegistry())
    .filter((r) => r.submittedBy?.toLowerCase() === u || r.repo.split("/")[0].toLowerCase() === u)
    .sort((a, b) => b.downloads - a.downloads)
    .map(toProject);
}
