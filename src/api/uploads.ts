// Projects uploaded straight to Neptune: rows in Supabase plus files in Supabase Storage.
// supabase/uploads.sql creates the tables, the buckets and the rules that keep them safe.
import { LOADERS } from "../../scripts/registry-schema.mjs";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "../config";
import { supabase } from "../lib/auth";
import { CONTENT } from "../lib/content";
import { tr } from "../lib/i18n";
import { resizeImage } from "../lib/image";
import type { RegistryProject } from "./neptune";
import type { ContentType } from "./types";

export type ReviewStatus = "pending" | "approved" | "rejected";
export type Channel = "release" | "beta" | "alpha";

export const LINK_KEYS = ["source", "issues", "website", "discord", "wiki", "donate"] as const;
export type LinkKey = (typeof LINK_KEYS)[number];

export interface HostedProject {
  id: string;
  slug: string;
  owner: string;
  author: string;
  title: string;
  summary: string;
  description: string;
  type: ContentType;
  loaders: string[];
  game_versions: string[];
  categories: string[];
  icon_path: string | null;
  links: Partial<Record<LinkKey, string>>;
  license: string | null;
  status: ReviewStatus;
  review_note: string | null;
  downloads: number;
  created_at: string;
  updated_at: string;
}

export interface HostedVersion {
  id: string;
  project_id: string;
  owner: string;
  version_number: string;
  title: string;
  changelog: string;
  channel: Channel;
  game_versions: string[];
  loaders: string[];
  file_name: string;
  file_path: string;
  file_size: number;
  sha1: string | null;
  status: ReviewStatus;
  review_note: string | null;
  downloads: number;
  created_at: string;
}

export interface ProjectWithVersions extends HostedProject {
  versions: HostedVersion[];
}

/** Largest file people can upload. Matches the mod-files bucket in supabase/uploads.sql. */
export const MAX_FILE = 100 * 1024 * 1024;
const FILES = "mod-files";
const ICONS = "mod-icons";

export const uploadsEnabled = supabase !== null;

function db() {
  if (!supabase) throw new Error(tr("Uploads need accounts, which aren't set up on this site yet."));
  return supabase;
}

const NOT_SET_UP = () => tr("Uploads aren't switched on yet. The site owner needs to run supabase/uploads.sql in Supabase.");

/** Database errors, reworded for people where it helps. */
function friendly(e: { message?: string; code?: string } | null | undefined): Error {
  const m = e?.message ?? "";
  if (e?.code === "PGRST205" || e?.code === "42P01" || /could not find the table|does not exist/i.test(m)) return new Error(NOT_SET_UP());
  if (e?.code === "23505" && /slug/.test(m)) return new Error(tr("That URL name is taken. Pick another one."));
  if (e?.code === "23505" && /version_number/.test(m)) return new Error(tr("This project already has a version with that number."));
  if (e?.code === "42501" || /row-level security/i.test(m)) return new Error(tr("Your account can't do that. Try signing out and in again."));
  if (e?.code === "PGRST116") return new Error(tr("That project wasn't found, or it isn't yours."));
  return new Error(m || tr("Something went wrong. Try again."));
}

const HTTPS = /^https:\/\/[^\s"<>]{3,300}$/;
export const safeLink = (u: string | undefined | null) => (u && HTTPS.test(u) ? u : null);

export function iconUrl(path: string | null): string | null {
  return path && SUPABASE_URL ? `${SUPABASE_URL}/storage/v1/object/public/${ICONS}/${path}` : null;
}

export const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

// ───────────── Public listing ─────────────

const LIST = "id,slug,author,title,summary,type,loaders,game_versions,categories,icon_path,links,license,downloads,created_at,updated_at";
const FILE_LIST = "id,project_id,version_number,title,changelog,channel,game_versions,loaders,file_name,file_path,file_size,sha1,downloads,created_at";

let approved: { at: number; p: Promise<RegistryProject[]> } | null = null;

/** Approved uploads in the same shape as registry.json entries, cached for a minute. */
export function hostedRegistry(): Promise<RegistryProject[]> {
  if (!supabase) return Promise.resolve([]);
  if (approved && Date.now() - approved.at < 60_000) return approved.p;
  const sb = supabase;
  const p = Promise.all([
    sb.from("hosted_projects").select(LIST).eq("status", "approved").limit(1000),
    sb.from("hosted_versions").select(FILE_LIST).eq("status", "approved").order("created_at", { ascending: false }).limit(5000),
  ])
    .then(([projects, files]) => {
      if (projects.error || files.error) return [];
      const byProject = new Map<string, HostedVersion[]>();
      for (const v of files.data as unknown as HostedVersion[]) {
        const list = byProject.get(v.project_id) ?? [];
        list.push(v);
        byProject.set(v.project_id, list);
      }
      return (projects.data as unknown as HostedProject[]).map((r) => toRegistry(r, byProject.get(r.id) ?? []));
    })
    .catch(() => []);
  approved = { at: Date.now(), p };
  return p;
}

/** Forget the cached listing, e.g. right after approving something. */
export function refreshHosted() {
  approved = null;
}

function toRegistry(r: HostedProject, files: HostedVersion[]): RegistryProject {
  const latest = files[0]?.created_at;
  const links: RegistryProject["links"] = {};
  for (const k of ["website", "discord", "wiki", "donate"] as const) {
    const url = safeLink(r.links?.[k]);
    if (url) links[k] = url;
  }
  return {
    slug: r.slug,
    title: r.title,
    summary: r.summary,
    type: r.type,
    repo: "",
    loaders: r.loaders,
    gameVersions: [...new Set([...r.game_versions, ...files.flatMap((v) => v.game_versions)])],
    categories: r.categories,
    icon: iconUrl(r.icon_path),
    links,
    author: r.author,
    submittedBy: "",
    downloads: r.downloads,
    stars: 0,
    created: r.created_at,
    updated: latest && latest > r.updated_at ? latest : r.updated_at,
    license: r.license,
    issues: safeLink(r.links?.issues),
    body: "",
    versions: files.map((v) => ({
      id: v.id,
      name: v.title || v.version_number,
      tag: v.version_number,
      date: v.created_at,
      channel: v.channel,
      downloads: v.downloads,
      gameVersions: v.game_versions,
      loaders: v.loaders,
      fileName: v.file_name,
      downloadUrl: null,
      pageUrl: "",
      filePath: v.file_path,
      changelog: v.changelog,
    })),
    hosted: { id: r.id, source: safeLink(r.links?.source) },
  };
}

/** The long description, fetched only when someone opens the project. */
export async function hostedDescription(id: string): Promise<string> {
  if (!supabase) return "";
  const { data } = await supabase.from("hosted_projects").select("description").eq("id", id).maybeSingle();
  return (data as { description?: string } | null)?.description ?? "";
}

/** Counts the download, then sends the browser to a short-lived link for the file. */
export async function downloadHostedFile(versionId: string, path: string, fileName: string, count = true) {
  const sb = db();
  if (count) sb.rpc("count_download", { version_id: versionId }).then(() => undefined, () => undefined);
  const { data, error } = await sb.storage.from(FILES).createSignedUrl(path, 300, { download: fileName });
  if (error || !data) throw new Error(tr("Couldn't start the download. Try again in a moment."));
  window.location.href = data.signedUrl;
}

// ───────────── Your uploads ─────────────

export async function myProjects(userId: string): Promise<ProjectWithVersions[]> {
  const { data, error } = await db()
    .from("hosted_projects")
    .select("*, versions:hosted_versions(*)")
    .eq("owner", userId)
    .order("created_at", { ascending: false });
  if (error) throw friendly(error);
  return (data as unknown as ProjectWithVersions[]).map((p) => ({
    ...p,
    versions: [...(p.versions ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)),
  }));
}

export interface ProjectInput {
  slug: string;
  author: string;
  title: string;
  summary: string;
  description: string;
  type: ContentType;
  loaders: string[];
  game_versions: string[];
  categories: string[];
  links: Partial<Record<LinkKey, string>>;
  license: string | null;
}

export interface VersionInput {
  version_number: string;
  title: string;
  changelog: string;
  channel: Channel;
  game_versions: string[];
  loaders: string[];
}

export async function createProject(input: ProjectInput): Promise<HostedProject> {
  const { data, error } = await db().from("hosted_projects").insert(input).select().single();
  if (error) throw friendly(error);
  return data as HostedProject;
}

/** The URL name can't change once a project exists (links to it would break). */
export async function updateProject(id: string, patch: Partial<Omit<ProjectInput, "slug">> & { icon_path?: string | null }): Promise<HostedProject> {
  const { data, error } = await db().from("hosted_projects").update(patch).eq("id", id).select().single();
  if (error) throw friendly(error);
  return data as HostedProject;
}

/** Storage keys keep to plain characters; the extension is lowercased so the rules recognise it. */
export function safeFileName(name: string): string {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  const base = (dot > 0 ? name.slice(0, dot) : name)
    .normalize("NFKD")
    .replace(/[^\w.+-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 100);
  return `${base || "file"}.${ext}`;
}

export const fileExt = (name: string) => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot).toLowerCase() : "";
};

async function sha1(file: Blob): Promise<string | null> {
  try {
    const hash = await crypto.subtle.digest("SHA-1", await file.arrayBuffer());
    return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

function storageError(status: number, body: string): Error {
  let msg = "";
  try {
    msg = String(JSON.parse(body).message ?? "");
  } catch {
    msg = body.slice(0, 200);
  }
  if (status === 413 || /maximum allowed size|too large/i.test(msg)) return new Error(tr("That file is too big. Files can be up to {a}.", { a: formatSize(MAX_FILE) }));
  if (/mime type/i.test(msg)) return new Error(tr("That kind of file can't be uploaded here."));
  if (/bucket not found/i.test(msg)) return new Error(NOT_SET_UP());
  if (/already exists|duplicate/i.test(msg)) return new Error(tr("This file was already uploaded."));
  if (/row-level security|unauthorized|jwt/i.test(msg) || status === 401 || status === 403) return new Error(tr("The upload was refused. Sign out and in again, then retry."));
  return new Error(msg || tr("The upload failed ({a}).", { a: status }));
}

/** Uploads with progress (supabase-js can't report it), straight to the Storage API. */
async function putObject(bucket: string, path: string, body: Blob, contentType: string, onProgress?: (done: number) => void) {
  const { data } = await db().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error(tr("Your sign-in expired. Sign in again, then retry."));
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${SUPABASE_URL}/storage/v1/object/${bucket}/${path.split("/").map(encodeURIComponent).join("/")}`);
    xhr.setRequestHeader("authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", SUPABASE_ANON_KEY);
    xhr.setRequestHeader("content-type", contentType);
    xhr.setRequestHeader("cache-control", "max-age=3600");
    xhr.setRequestHeader("x-upsert", "false");
    if (onProgress) xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(storageError(xhr.status, xhr.responseText)));
    xhr.onerror = () => reject(new Error(tr("The upload was interrupted. Check your connection and try again.")));
    xhr.send(body);
  });
}

/** Adds a version: the row first (it decides where the file goes), then the file itself. */
export async function uploadVersion(projectId: string, input: VersionInput, file: File, onProgress?: (done: number) => void): Promise<HostedVersion> {
  const sb = db();
  const file_name = safeFileName(file.name);
  const { data, error } = await sb
    .from("hosted_versions")
    .insert({ project_id: projectId, ...input, file_name, file_size: file.size, sha1: await sha1(file) })
    .select()
    .single();
  if (error) throw friendly(error);
  const v = data as HostedVersion;
  try {
    await putObject(FILES, v.file_path, file, file_name.endsWith(".jar") ? "application/java-archive" : "application/zip", onProgress);
  } catch (e) {
    await sb.from("hosted_versions").delete().eq("id", v.id);
    throw e;
  }
  return v;
}

function dataUrlToBlob(url: string): Blob {
  const [head, b64] = url.split(",");
  const type = /data:([^;]+)/.exec(head)?.[1] ?? "image/png";
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** Squares and shrinks the icon to 256px, uploads it, and returns its storage path. */
export async function uploadIcon(userId: string, projectId: string, file: File): Promise<string> {
  const blob = dataUrlToBlob(await resizeImage(file, 256, 256, true));
  const ext = blob.type === "image/webp" ? "webp" : "png";
  const path = `${userId}/${projectId}/icon-${Date.now().toString(36)}.${ext}`;
  await putObject(ICONS, path, blob, blob.type);
  return path;
}

export async function removeIcon(path: string) {
  await db().storage.from(ICONS).remove([path]);
}

export async function deleteVersion(v: HostedVersion) {
  const sb = db();
  const { error } = await sb.from("hosted_versions").delete().eq("id", v.id);
  if (error) throw friendly(error);
  // The file can only go once nothing points at it.
  await sb.storage.from(FILES).remove([v.file_path]);
}

export async function deleteProject(p: ProjectWithVersions) {
  const sb = db();
  const { error } = await sb.from("hosted_projects").delete().eq("id", p.id);
  if (error) throw friendly(error);
  const files = p.versions.map((v) => v.file_path);
  if (files.length) await sb.storage.from(FILES).remove(files);
  if (p.icon_path) await sb.storage.from(ICONS).remove([p.icon_path]);
}

// ───────────── Checking the form ─────────────

export interface UploadDraft {
  title: string;
  slug: string;
  slugEdited: boolean;
  author: string;
  summary: string;
  description: string;
  type: ContentType;
  loaders: string[];
  gameVersions: string[];
  categories: string[];
  license: string;
  links: Record<LinkKey, string>;
  versionNumber: string;
  versionTitle: string;
  channel: Channel;
  changelog: string;
}

const SLUG = /^[a-z0-9][a-z0-9-]{1,40}$/;
const GAME_VERSION = /^\d+(\.\d+){1,2}$/;
export const VERSION_NUMBER = /^[A-Za-z0-9][A-Za-z0-9.+_-]{0,39}$/;

export function projectErrors(d: UploadDraft): string[] {
  const e: string[] = [];
  const title = d.title.trim();
  const summary = d.summary.trim();
  if (title.length < 2 || title.length > 60) e.push(tr("The name must be 2–60 characters."));
  if (!SLUG.test(d.slug)) e.push(tr("The URL name must be 2–41 characters: lowercase letters, numbers and dashes."));
  if (!d.author.trim() || d.author.trim().length > 40) e.push(tr("Add an author name (up to 40 characters)."));
  if (summary.length < 10 || summary.length > 200) e.push(tr("The summary must be 10–200 characters."));
  if (d.description.length > 50000) e.push(tr("The description is too long."));
  if (d.loaders.some((l) => !LOADERS.includes(l)) || d.loaders.length > 8) e.push(tr("Pick at most 8 loaders."));
  if (d.gameVersions.some((v) => !GAME_VERSION.test(v)) || d.gameVersions.length > 80) e.push(tr("Pick at most 80 game versions."));
  if (d.categories.length > 3) e.push(tr("Pick at most 3 categories."));
  if (d.license.trim().length > 60) e.push(tr("The license name is too long."));
  for (const k of LINK_KEYS) if (d.links[k] && !HTTPS.test(d.links[k])) e.push(tr("Links must start with https://"));
  return [...new Set(e)];
}

export function versionErrors(d: Pick<UploadDraft, "versionNumber" | "versionTitle" | "changelog" | "type">, file: File | null): string[] {
  const e: string[] = [];
  if (!VERSION_NUMBER.test(d.versionNumber.trim())) e.push(tr("The version number can use letters, numbers, dots, dashes, underscores and +, like 1.2.0."));
  if (d.versionTitle.length > 80) e.push(tr("The version name must be up to 80 characters."));
  if (d.changelog.length > 20000) e.push(tr("The changelog is too long."));
  const allowed = CONTENT[d.type].files;
  if (!file) e.push(tr("Choose the file people will download."));
  else if (!allowed.includes(fileExt(file.name))) e.push(tr("This type needs a {a} file.", { a: allowed.join(tr(" or ")) }));
  else if (file.size > MAX_FILE) e.push(tr("That file is too big. Files can be up to {a}.", { a: formatSize(MAX_FILE) }));
  else if (file.size === 0) e.push(tr("That file is empty."));
  return e;
}

export function toProjectInput(d: UploadDraft): ProjectInput {
  const links: Partial<Record<LinkKey, string>> = {};
  for (const k of LINK_KEYS) if (d.links[k].trim()) links[k] = d.links[k].trim();
  return {
    slug: d.slug,
    author: d.author.trim(),
    title: d.title.trim(),
    summary: d.summary.trim(),
    description: d.description,
    type: d.type,
    loaders: d.loaders,
    game_versions: d.gameVersions,
    categories: d.categories,
    links,
    license: d.license.trim() || null,
  };
}

export const toVersionInput = (d: UploadDraft): VersionInput => ({
  version_number: d.versionNumber.trim(),
  title: d.versionTitle.trim(),
  changelog: d.changelog,
  channel: d.channel,
  game_versions: d.gameVersions,
  loaders: d.loaders,
});

// ───────────── Reviewing (moderators) ─────────────

let modCheck: { uid: string; p: Promise<boolean> } | null = null;

export function isModerator(uid: string | undefined | null): Promise<boolean> {
  if (!supabase || !uid) return Promise.resolve(false);
  if (modCheck?.uid !== uid) {
    const p = Promise.resolve(supabase.rpc("is_moderator")).then(
      ({ data, error }) => !error && data === true,
      () => false,
    );
    modCheck = { uid, p };
  }
  return modCheck.p;
}

export interface ReviewItem {
  project: HostedProject;
  versions: HostedVersion[];
  /** True when the project itself waits for review, not just new files for a live project. */
  isNew: boolean;
}

export async function reviewQueue(): Promise<ReviewItem[]> {
  const sb = db();
  const [projects, files] = await Promise.all([
    sb.from("hosted_projects").select("*").eq("status", "pending").order("created_at"),
    sb.from("hosted_versions").select("*, project:hosted_projects(*)").eq("status", "pending").order("created_at"),
  ]);
  if (projects.error) throw friendly(projects.error);
  if (files.error) throw friendly(files.error);
  const items = new Map<string, ReviewItem>();
  for (const p of projects.data as unknown as HostedProject[]) items.set(p.id, { project: p, versions: [], isNew: true });
  for (const row of files.data as unknown as (HostedVersion & { project: HostedProject | null })[]) {
    const { project, ...v } = row;
    if (!project || project.status === "rejected") continue;
    const item = items.get(project.id) ?? { project, versions: [], isNew: false };
    item.versions.push(v);
    items.set(project.id, item);
  }
  return [...items.values()];
}

/** Approve or reject a project. Fails if the owner changed it after the page loaded. */
export async function reviewProject(p: HostedProject, status: "approved" | "rejected", note: string) {
  const { data, error } = await db()
    .from("hosted_projects")
    .update({ status, review_note: note.trim() || null })
    .eq("id", p.id)
    .eq("updated_at", p.updated_at)
    .select("id");
  if (error) throw friendly(error);
  if (!data?.length) throw new Error(tr("This project changed while you were looking at it. Reload and check it again."));
  refreshHosted();
}

export async function reviewVersion(v: HostedVersion, status: "approved" | "rejected", note: string) {
  const { data, error } = await db()
    .from("hosted_versions")
    .update({ status, review_note: note.trim() || null })
    .eq("id", v.id)
    .eq("created_at", v.created_at)
    .select("id");
  if (error) throw friendly(error);
  if (!data?.length) throw new Error(tr("This file was replaced while you were looking at it. Reload and check it again."));
  refreshHosted();
}
