// The "Upload files" side of the Publish page: projects whose files Neptune hosts itself.
import { CloudUpload, ExternalLink, FileArchive, ImagePlus, Pencil, Plus, Trash, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getNeptuneCategories, loadRegistry } from "../api/neptune";
import { gameVersionsFor } from "../api/search";
import type { ContentType, Edition, Project } from "../api/types";
import {
  LINK_KEYS,
  MAX_FILE,
  createProject,
  deleteProject,
  deleteVersion,
  formatSize,
  iconUrl,
  isModerator,
  myProjects,
  projectErrors,
  removeIcon,
  reviewProject,
  reviewVersion,
  toProjectInput,
  toVersionInput,
  updateProject,
  uploadIcon,
  uploadVersion,
  versionErrors,
  type Channel,
  type LinkKey,
  type ProjectWithVersions,
  type UploadDraft,
} from "../api/uploads";
import { Field, Pill, Section, Segmented, toggleIn } from "../components/form";
import { ProjectRow } from "../components/ProjectList";
import { Notice, ProgressBar, ProjectIcon, Select, Skeleton, StatusBadge } from "../components/ui";
import { returnAfterSignIn, useAuth } from "../lib/auth";
import { CONTENT, EDITIONS, labelize, loaderLabel, typesFor } from "../lib/content";
import { formatDate } from "../lib/format";
import { renderMarkdown } from "../lib/html";
import { tr } from "../lib/i18n";
import { Link } from "../lib/router";
import { DEFAULT_UPLOAD, profileStore, uploadDraftStore } from "../lib/store";
import { useAsync } from "../lib/useAsync";

type Setter = (patch: Partial<UploadDraft> | ((d: UploadDraft) => Partial<UploadDraft>)) => void;

export const LINK_LABEL: Record<LinkKey, string> = {
  source: tr("Source code"),
  issues: tr("Issue tracker"),
  website: tr("Website"),
  discord: "Discord",
  wiki: tr("Wiki"),
  donate: tr("Donate"),
};

const LICENSES = ["MIT", "Apache-2.0", "GPL-3.0-only", "LGPL-3.0-only", "MPL-2.0", "CC-BY-4.0", "CC0-1.0", "ARR"];

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 41);

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 1.2.3 → 1.2.4, so the next upload has a sensible default. */
const nextVersion = (v?: string) => (v ? v.replace(/(\d+)(?!.*\d)/, (n) => String(Number(n) + 1)) : "1.0.0");

function fromProject(p: ProjectWithVersions): UploadDraft {
  return {
    ...DEFAULT_UPLOAD,
    title: p.title,
    slug: p.slug,
    slugEdited: true,
    author: p.author,
    summary: p.summary,
    description: p.description,
    type: p.type,
    loaders: p.loaders,
    gameVersions: p.game_versions,
    categories: p.categories,
    license: p.license ?? "",
    links: { ...DEFAULT_UPLOAD.links, ...p.links },
  };
}

function useObjectUrl(file: File | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url;
}

type Mode = { kind: "new" } | { kind: "edit"; project: ProjectWithVersions } | { kind: "version"; project: ProjectWithVersions };

export function UploadPanel() {
  const auth = useAuth();
  const uid = auth.user?.id;
  const [reload, setReload] = useState(0);
  const mine = useAsync(() => (uid ? myProjects(uid) : Promise.resolve([] as ProjectWithVersions[])), [uid, reload]);
  const [moderator, setModerator] = useState(false);
  useEffect(() => {
    let live = true;
    isModerator(uid).then((m) => live && setModerator(m));
    return () => {
      live = false;
    };
  }, [uid]);
  const [mode, setMode] = useState<Mode>({ kind: "new" });
  const [formKey, setFormKey] = useState(0);
  const [done, setDone] = useState<string | null>(null);
  const formRef = useRef<HTMLDivElement>(null);

  if (auth.status === "loading") return <Skeleton className="h-64" />;
  if (!uid) {
    return (
      <div className="panel mx-auto max-w-lg p-6 text-center">
        <CloudUpload size={30} className="mx-auto text-accent" />
        <h2 className="mt-2 text-[16px] font-semibold">{tr("Sign in to upload")}</h2>
        <p className="mt-1 text-[13px] text-muted">{tr("Uploads belong to your Neptune account, so only you can change them.")}</p>
        <Link to="/signin" className="btn btn-primary mt-4" onClick={() => returnAfterSignIn("/publish")}>
          {tr("Sign in")}
        </Link>
      </div>
    );
  }

  const pick = (m: Mode) => {
    setDone(null);
    setMode(m);
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const finish = (message: string) => {
    setDone(message);
    setMode({ kind: "new" });
    setFormKey((k) => k + 1);
    setReload((n) => n + 1);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="space-y-6">
      {done && <Notice tone="ok">{done}</Notice>}
      {mine.error && <Notice tone="error">{mine.error}</Notice>}
      {mine.data && mine.data.length > 0 && (
        <MyUploads
          projects={mine.data}
          onEdit={(project) => pick({ kind: "edit", project })}
          onAddVersion={(project) => pick({ kind: "version", project })}
          onChanged={() => setReload((n) => n + 1)}
        />
      )}
      <div ref={formRef} className="scroll-mt-32">
        {mode.kind === "version" ? (
          <VersionForm key={mode.project.id} project={mode.project} moderator={moderator} onCancel={() => setMode({ kind: "new" })} onDone={finish} />
        ) : (
          <ProjectForm
            key={mode.kind === "edit" ? mode.project.id : `new-${formKey}`}
            userId={uid}
            project={mode.kind === "edit" ? mode.project : undefined}
            moderator={moderator}
            onCancel={mode.kind === "edit" ? () => setMode({ kind: "new" }) : undefined}
            onDone={finish}
          />
        )}
      </div>
    </div>
  );
}

function MyUploads({
  projects,
  onEdit,
  onAddVersion,
  onChanged,
}: {
  projects: ProjectWithVersions[];
  onEdit: (p: ProjectWithVersions) => void;
  onAddVersion: (p: ProjectWithVersions) => void;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (id: string, fn: () => Promise<void>) => {
    setBusy(id);
    setError(null);
    try {
      await fn();
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section id="mine" title={tr("Your uploads")} hint={tr("A moderator checks everything you upload before anyone else can see it.")}>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="space-y-3">
        {projects.map((p) => (
          <div key={p.id} className="rounded-xl border border-line bg-surface-2 p-3">
            <div className="flex flex-wrap items-start gap-3">
              <ProjectIcon src={iconUrl(p.icon_path)} alt="" size={44} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-fg">{p.title}</span>
                  <StatusBadge status={p.status} />
                </div>
                <p className="truncate text-[12px] text-muted">
                  {CONTENT[p.type].singular} · <span className="font-mono">{p.slug}</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {p.status === "approved" && (
                  <Link to={`/project/neptune/${p.slug}`} className="btn">
                    <ExternalLink size={13} /> {tr("View")}
                  </Link>
                )}
                <button className="btn" onClick={() => onAddVersion(p)} disabled={busy !== null}>
                  <Plus size={14} /> {tr("New version")}
                </button>
                <button className="btn" onClick={() => onEdit(p)} disabled={busy !== null}>
                  <Pencil size={13} /> {tr("Edit")}
                </button>
                <button
                  className="btn btn-ghost btn-icon"
                  disabled={busy !== null}
                  title={tr("Delete project")}
                  aria-label={tr("Delete project")}
                  onClick={() => confirm(tr("Delete {a} and all its files? This can't be undone.", { a: p.title })) && run(p.id, () => deleteProject(p))}
                >
                  <Trash size={14} />
                </button>
              </div>
            </div>
            {p.status === "rejected" && (
              <div className="mt-2">
                <Notice tone="error">
                  {p.review_note ? tr("A moderator asked for changes: {a}", { a: p.review_note }) : tr("A moderator asked for changes.")}{" "}
                  {tr("Edit the details to send it back for review.")}
                </Notice>
              </div>
            )}
            {p.versions.length > 0 ? (
              <ul className="mt-3 divide-y divide-line rounded-lg border border-line">
                {p.versions.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[12px]">
                    <FileArchive size={14} className="text-faint" />
                    <span className="font-medium text-fg">{v.version_number}</span>
                    <span className="min-w-0 truncate text-muted">
                      {v.file_name} · {formatSize(v.file_size)} · {formatDate(v.created_at)}
                    </span>
                    <span className="ml-auto flex items-center gap-2">
                      <StatusBadge status={v.status} />
                      <button
                        className="btn btn-ghost btn-icon h-6 w-6"
                        disabled={busy !== null}
                        title={tr("Delete this version")}
                        aria-label={tr("Delete this version")}
                        onClick={() => confirm(tr("Delete version {a}? This can't be undone.", { a: v.version_number })) && run(v.id, () => deleteVersion(v))}
                      >
                        <Trash size={12} />
                      </button>
                    </span>
                    {v.status === "rejected" && v.review_note && <p className="w-full text-[var(--error-text)]">{v.review_note}</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-[12px] text-faint">{tr("No files yet. Add a version so people have something to download.")}</p>
            )}
          </div>
        ))}
      </div>
    </Section>
  );
}

function ProjectForm({
  userId,
  project,
  moderator,
  onCancel,
  onDone,
}: {
  userId: string;
  project?: ProjectWithVersions;
  moderator: boolean;
  onCancel?: () => void;
  onDone: (message: string) => void;
}) {
  const profile = profileStore.use();
  const [d, setD] = useState<UploadDraft>(() => {
    if (project) return fromProject(project);
    const saved = uploadDraftStore.get();
    return saved.author ? saved : { ...saved, author: (profile.displayName || profile.handle).slice(0, 40) };
  });
  useEffect(() => {
    if (!project) uploadDraftStore.set(d);
  }, [d, project]);
  const set: Setter = (patch) => setD((x) => ({ ...x, ...(typeof patch === "function" ? patch(x) : patch) }));

  const [file, setFile] = useState<File | null>(null);
  const [icon, setIcon] = useState<File | null>(null);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState<{ step: string; progress: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const listed = useAsync(() => loadRegistry().then((list) => new Set(list.map((r) => r.slug))), []);
  const picked = useObjectUrl(icon);
  const iconSrc = picked ?? (project ? iconUrl(project.icon_path) : null);
  const cfg = CONTENT[d.type];

  const errors = [
    ...(!project && listed.data?.has(d.slug) ? [tr("That URL name is taken. Pick another one.")] : []),
    ...projectErrors(d),
    ...(project ? [] : versionErrors(d, file)),
    ...(icon && !icon.type.startsWith("image/") ? [tr("The icon has to be an image.")] : []),
  ];

  const submit = async () => {
    setTouched(true);
    if (errors.length || busy) return;
    setError(null);
    try {
      if (project) {
        setBusy({ step: tr("Saving…"), progress: null });
        const { slug, ...patch } = toProjectInput(d);
        void slug;
        const icon_path = icon ? await uploadIcon(userId, project.id, icon) : project.icon_path;
        await updateProject(project.id, { ...patch, icon_path });
        if (icon && project.icon_path) removeIcon(project.icon_path).catch(() => undefined);
        onDone(project.status === "rejected" ? tr("Saved and sent back for review.") : tr("Your changes are saved."));
        return;
      }
      setBusy({ step: tr("Creating the project…"), progress: null });
      let created = await createProject(toProjectInput(d));
      try {
        setBusy({ step: tr("Uploading {a}…", { a: file!.name }), progress: 0 });
        const version = await uploadVersion(created.id, toVersionInput(d), file!, (progress) => setBusy((b) => b && { ...b, progress }));
        if (icon) {
          setBusy({ step: tr("Uploading the icon…"), progress: null });
          created = await uploadIcon(userId, created.id, icon)
            .then((icon_path) => updateProject(created.id, { icon_path }))
            .catch(() => created);
        }
        if (moderator) {
          await reviewProject(created, "approved", "");
          await reviewVersion(version, "approved", "");
        }
      } catch (e) {
        await deleteProject({ ...created, versions: [] }).catch(() => undefined);
        throw e;
      }
      uploadDraftStore.set({ ...DEFAULT_UPLOAD, author: d.author });
      onDone(
        moderator
          ? tr("{a} is live on Neptune.", { a: d.title.trim() })
          : tr("{a} is uploaded. A moderator will check it soon, and you'll see its status here.", { a: d.title.trim() }),
      );
    } catch (e) {
      setError(errorText(e));
      setBusy(null);
    }
  };

  const preview: Project = {
    source: "neptune",
    id: d.slug || "preview",
    slug: d.slug,
    title: d.title || tr("Your project"),
    summary: d.summary || tr("A short summary of what your project does."),
    icon: iconSrc,
    author: d.author || "you",
    downloads: project?.downloads ?? 0,
    follows: null,
    updated: "",
    created: "",
    categories: d.categories,
    loaders: d.loaders,
    gameVersions: d.gameVersions,
    url: "",
    type: d.type,
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="min-w-0 space-y-5">
        <Section
          id="details"
          title={project ? tr("Edit {a}", { a: project.title }) : tr("1. Details")}
          hint={project?.status === "approved" ? tr("Changes show up on the project page right away.") : undefined}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr("Name")}>
              <input
                className="input"
                value={d.title}
                maxLength={60}
                onChange={(e) => set({ title: e.target.value, slug: d.slugEdited ? d.slug : slugify(e.target.value) })}
              />
            </Field>
            <Field
              label={tr("URL name")}
              hint={
                project
                  ? tr("This can't change once the project exists.")
                  : d.slug
                    ? `${location.host}${location.pathname}#/project/neptune/${d.slug}`
                    : tr("Lowercase letters, numbers and dashes.")
              }
            >
              <input
                className="input font-mono text-[12px]"
                value={d.slug}
                maxLength={41}
                disabled={!!project}
                onChange={(e) => set({ slug: slugify(e.target.value), slugEdited: true })}
              />
            </Field>
          </div>
          <Field label={tr("Author")} hint={tr("Shown as “by …” on the project.")}>
            <input className="input max-w-xs" value={d.author} maxLength={40} onChange={(e) => set({ author: e.target.value })} />
          </Field>
          <Field label={tr("Summary")} hint={tr("{a}/200. Shown in search results.", { a: d.summary.length })}>
            <textarea className="input" rows={2} maxLength={200} value={d.summary} onChange={(e) => set({ summary: e.target.value })} />
          </Field>
          <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
            <div>
              <span className="label">{tr("Edition")}</span>
              <Segmented<Edition>
                value={cfg.edition}
                options={EDITIONS.map((e) => [e.value, tr("{a} Edition", { a: e.label })])}
                // Versions, loaders and categories differ between editions, so start those over.
                onChange={(ed) => ed !== cfg.edition && set({ type: typesFor(ed)[0], loaders: [], categories: [], gameVersions: [] })}
              />
            </div>
            <Field label={tr("Type")} hint={tr("Players download a {a} file.", { a: cfg.files.join(tr(" or ")) })}>
              <Select value={d.type} onChange={(e) => set({ type: e.target.value as ContentType, loaders: [], categories: [] })} className="w-52">
                {typesFor(cfg.edition).map((t) => (
                  <option key={t} value={t}>
                    {CONTENT[t].label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-3">
              <span className="label mb-0">{tr("Description")}</span>
              <Segmented<"write" | "preview">
                value={showPreview ? "preview" : "write"}
                options={[
                  ["write", tr("Write")],
                  ["preview", tr("Preview")],
                ]}
                onChange={(v) => setShowPreview(v === "preview")}
              />
            </div>
            {showPreview ? (
              <div className="min-h-40 rounded-xl border border-line bg-surface-2 p-4">
                {d.description.trim() ? (
                  <article className="prose-body" dangerouslySetInnerHTML={{ __html: renderMarkdown(d.description) }} />
                ) : (
                  <p className="text-faint">{tr("Nothing to preview yet.")}</p>
                )}
              </div>
            ) : (
              <textarea
                className="input font-mono text-[12.5px]"
                rows={10}
                maxLength={50000}
                value={d.description}
                placeholder={tr("What it does, how to use it, what's new… Markdown works.")}
                onChange={(e) => set({ description: e.target.value })}
              />
            )}
          </div>
        </Section>

        <Section id="compat" title={project ? tr("Compatibility") : tr("2. Compatibility")}>
          <CompatFields d={d} set={set} />
          <CategoryPicker type={d.type} value={d.categories} onChange={(fn) => set((x) => ({ categories: fn(x.categories) }))} />
        </Section>

        {!project && (
          <Section id="file" title={tr("3. File")} hint={tr("The first version people can download. You can add more versions later.")}>
            <VersionFields d={d} set={set} file={file} setFile={setFile} />
          </Section>
        )}

        <Section id="extras" title={project ? tr("Icon and links") : tr("4. Icon and links")} hint={tr("All optional.")}>
          <div className="flex flex-wrap items-center gap-4">
            <ProjectIcon src={iconSrc} alt="" size={72} />
            <div className="flex flex-wrap items-center gap-2">
              <label className="btn cursor-pointer">
                <ImagePlus size={14} /> {iconSrc ? tr("Replace icon") : tr("Choose icon")}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) setIcon(f);
                    e.target.value = "";
                  }}
                />
              </label>
              {icon && (
                <button type="button" className="btn btn-ghost" onClick={() => setIcon(null)}>
                  <X size={13} /> {tr("Undo")}
                </button>
              )}
              <span className="w-full text-[12px] text-faint">{tr("Square images look best. It's resized to 256×256.")}</span>
            </div>
          </div>
          <Field label={tr("License")} hint={tr("For example MIT, or ARR (all rights reserved).")}>
            <input className="input max-w-xs" list="neptune-licenses" value={d.license} maxLength={60} onChange={(e) => set({ license: e.target.value })} />
            <datalist id="neptune-licenses">
              {LICENSES.map((l) => (
                <option key={l} value={l} />
              ))}
            </datalist>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            {LINK_KEYS.map((k) => (
              <Field key={k} label={LINK_LABEL[k]}>
                <input
                  className="input"
                  placeholder="https://"
                  value={d.links[k]}
                  onChange={(e) => {
                    const value = e.target.value.trim();
                    set((x) => ({ links: { ...x.links, [k]: value } }));
                  }}
                />
              </Field>
            ))}
          </div>
        </Section>
      </div>

      <aside>
        <div className="space-y-4 lg:sticky lg:top-32">
          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">{tr("Preview")}</p>
            <div className="panel pointer-events-none overflow-hidden">
              <ProjectRow p={preview} />
            </div>
          </div>
          {touched && errors.length > 0 && (
            <Notice tone="error">
              <ul className="space-y-0.5">
                {errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </Notice>
          )}
          {error && <Notice tone="error">{error}</Notice>}
          <div className="panel space-y-3 p-4">
            {busy ? (
              <div className="space-y-2">
                <p className="text-[13px] text-fg">{busy.step}</p>
                {busy.progress !== null && <ProgressBar value={busy.progress} label={busy.step} />}
              </div>
            ) : (
              <p className="text-[13px] text-muted">
                {moderator
                  ? tr("You're a moderator, so this goes live straight away.")
                  : project
                    ? project.status === "approved"
                      ? tr("Saved changes go live right away.")
                      : tr("Saving sends it to a moderator for review.")
                    : tr("A moderator checks every upload before it goes live. Until then, only you can see it.")}
              </p>
            )}
            <button className="btn btn-primary w-full" onClick={submit} disabled={!!busy}>
              <CloudUpload size={14} /> {project ? tr("Save changes") : tr("Upload")}
            </button>
            {onCancel && (
              <button className="btn btn-ghost w-full" onClick={onCancel} disabled={!!busy}>
                {tr("Cancel")}
              </button>
            )}
            {!project && <p className="text-[11px] text-faint">{tr("Your draft is saved in this browser. After a reload, pick the files again.")}</p>}
          </div>
        </div>
      </aside>
    </div>
  );
}

function VersionForm({
  project,
  moderator,
  onCancel,
  onDone,
}: {
  project: ProjectWithVersions;
  moderator: boolean;
  onCancel: () => void;
  onDone: (message: string) => void;
}) {
  const latest = project.versions[0];
  const [d, setD] = useState<UploadDraft>(() => ({
    ...DEFAULT_UPLOAD,
    type: project.type,
    loaders: latest?.loaders.length ? latest.loaders : project.loaders,
    gameVersions: latest?.game_versions.length ? latest.game_versions : project.game_versions,
    versionNumber: nextVersion(latest?.version_number),
  }));
  const set: Setter = (patch) => setD((x) => ({ ...x, ...(typeof patch === "function" ? patch(x) : patch) }));
  const [file, setFile] = useState<File | null>(null);
  const [touched, setTouched] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const taken = project.versions.some((v) => v.version_number === d.versionNumber.trim());
  const errors = [...versionErrors(d, file), ...(taken ? [tr("This project already has a version with that number.")] : [])];

  const submit = async () => {
    setTouched(true);
    if (errors.length || progress !== null) return;
    setError(null);
    setProgress(0);
    try {
      const v = await uploadVersion(project.id, toVersionInput(d), file!, setProgress);
      if (moderator) await reviewVersion(v, "approved", "");
      onDone(
        moderator
          ? tr("Version {a} is live.", { a: v.version_number })
          : tr("Version {a} is uploaded. It goes live once a moderator checks it.", { a: v.version_number }),
      );
    } catch (e) {
      setError(errorText(e));
      setProgress(null);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="min-w-0 space-y-5">
        <Section id="version" title={tr("New version of {a}", { a: project.title })}>
          <VersionFields d={d} set={set} file={file} setFile={setFile} />
        </Section>
        <Section id="version-compat" title={tr("Compatibility")}>
          <CompatFields d={d} set={set} />
        </Section>
      </div>
      <aside>
        <div className="space-y-4 lg:sticky lg:top-32">
          {touched && errors.length > 0 && (
            <Notice tone="error">
              <ul className="space-y-0.5">
                {errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </Notice>
          )}
          {error && <Notice tone="error">{error}</Notice>}
          <div className="panel space-y-3 p-4">
            {progress !== null ? (
              <div className="space-y-2">
                <p className="text-[13px] text-fg">{tr("Uploading {a}…", { a: file?.name ?? "" })}</p>
                <ProgressBar value={progress} />
              </div>
            ) : (
              <p className="text-[13px] text-muted">
                {moderator ? tr("You're a moderator, so this goes live straight away.") : tr("New files are checked by a moderator before people can download them.")}
              </p>
            )}
            <button className="btn btn-primary w-full" onClick={submit} disabled={progress !== null}>
              <CloudUpload size={14} /> {tr("Upload version")}
            </button>
            <button className="btn btn-ghost w-full" onClick={onCancel} disabled={progress !== null}>
              {tr("Cancel")}
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}

function VersionFields({ d, set, file, setFile }: { d: UploadDraft; set: Setter; file: File | null; setFile: (f: File | null) => void }) {
  const cfg = CONTENT[d.type];
  const kinds = cfg.files.join(tr(" or "));
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={tr("Version number")} hint={tr("Like 1.0.0. Every version needs its own.")}>
          <input
            className="input font-mono text-[12px]"
            value={d.versionNumber}
            maxLength={40}
            onChange={(e) => set({ versionNumber: e.target.value.replace(/\s+/g, "") })}
          />
        </Field>
        <Field label={tr("Version name")} hint={tr("Optional, like “The Nether update”.")}>
          <input className="input" value={d.versionTitle} maxLength={80} onChange={(e) => set({ versionTitle: e.target.value })} />
        </Field>
      </div>
      <div>
        <span className="label">{tr("Release channel")}</span>
        <Segmented<Channel>
          value={d.channel}
          options={[
            ["release", tr("Release")],
            ["beta", tr("Beta")],
            ["alpha", tr("Alpha")],
          ]}
          onChange={(channel) => set({ channel })}
        />
      </div>
      <Field label={tr("Changelog")} hint={tr("Optional.")}>
        <textarea className="input" rows={3} maxLength={20000} value={d.changelog} onChange={(e) => set({ changelog: e.target.value })} />
      </Field>
      <FileDrop
        accept={cfg.files.join(",")}
        file={file}
        onPick={setFile}
        label={tr("Drop your {a} file here, or click to choose it", { a: kinds })}
        hint={tr("Up to {a}.", { a: formatSize(MAX_FILE) })}
      />
    </>
  );
}

function FileDrop({ accept, file, onPick, label, hint }: { accept: string; file: File | null; onPick: (f: File) => void; label: string; hint: string }) {
  const [over, setOver] = useState(false);
  return (
    <label
      className="dropzone"
      data-over={over || undefined}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f) onPick(f);
      }}
    >
      <input
        type="file"
        accept={accept}
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onPick(f);
          e.target.value = "";
        }}
      />
      <CloudUpload size={24} className="text-accent" />
      {file ? (
        <span className="font-medium text-fg">
          {file.name} <span className="font-normal text-faint">· {formatSize(file.size)}</span>
        </span>
      ) : (
        <span className="font-medium text-fg">{label}</span>
      )}
      <span className="text-[12px] text-faint">{file ? tr("Click to pick a different file.") : hint}</span>
    </label>
  );
}

function CompatFields({ d, set }: { d: UploadDraft; set: Setter }) {
  const cfg = CONTENT[d.type];
  return (
    <>
      {cfg.loaders.length > 0 && (
        <div>
          <span className="label">{d.type === "plugins" ? tr("Platforms") : tr("Loaders")}</span>
          <div className="flex flex-wrap gap-1.5">
            {cfg.loaders.map((l) => (
              <Pill key={l} on={d.loaders.includes(l)} onClick={() => set((x) => ({ loaders: toggleIn(x.loaders, l, 8) }))}>
                {loaderLabel(l)}
              </Pill>
            ))}
          </div>
        </div>
      )}
      <GameVersionPicker edition={cfg.edition} value={d.gameVersions} onChange={(fn) => set((x) => ({ gameVersions: fn(x.gameVersions) }))} />
    </>
  );
}

function GameVersionPicker({ edition, value, onChange }: { edition: Edition; value: string[]; onChange: (fn: (list: string[]) => string[]) => void }) {
  const versions = useAsync(() => gameVersionsFor(edition), [edition]);
  const [filter, setFilter] = useState("");
  const [all, setAll] = useState(false);
  const list = (versions.data ?? []).filter((v) => v.startsWith(filter.trim()));
  const shown = all || filter ? list : list.slice(0, 24);
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <span className="label mb-0">
          {tr("Game versions")}
          {value.length > 0 && (
            <span className="text-faint">
              {" "}
              · {value.length} {tr("selected")}
            </span>
          )}
        </span>
        <input className="input h-7 w-32 text-[12px]" placeholder={tr("Filter, e.g. 1.20")} value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {shown.map((v) => (
          <Pill key={v} on={value.includes(v)} onClick={() => onChange((current) => toggleIn(current, v, 80))}>
            {v}
          </Pill>
        ))}
        {!all && !filter && list.length > 24 && (
          <button type="button" className="btn btn-ghost h-7" onClick={() => setAll(true)}>
            {tr("Show all")} {list.length}
          </button>
        )}
      </div>
    </div>
  );
}

function CategoryPicker({ type, value, onChange }: { type: ContentType; value: string[]; onChange: (fn: (list: string[]) => string[]) => void }) {
  const categories = useAsync(() => getNeptuneCategories(type), [type]);
  if (!categories.data?.length) return null;
  return (
    <div>
      <span className="label">
        {tr("Categories")} <span className="text-faint">{tr("· up to 3")}</span>
      </span>
      <div className="flex flex-wrap gap-1.5">
        {categories.data.map((c) => (
          <Pill
            key={c.id}
            on={value.includes(c.id)}
            disabled={!value.includes(c.id) && value.length >= 3}
            onClick={() => onChange((current) => toggleIn(current, c.id, 3))}
          >
            {labelize(c.name)}
          </Pill>
        ))}
      </div>
    </div>
  );
}
