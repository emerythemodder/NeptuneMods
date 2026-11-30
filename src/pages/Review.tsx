// Moderators approve or reject uploads here before they go public.
import { Check, CircleCheck, Download, ExternalLink, Eye, FileArchive, RefreshCw, Trash, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import {
  LINK_KEYS,
  deleteProject,
  downloadHostedFile,
  formatSize,
  iconUrl,
  isModerator,
  reviewProject,
  reviewQueue,
  reviewVersion,
  safeLink,
  uploadsEnabled,
  type ReviewItem,
} from "../api/uploads";
import { Empty, Notice, PageHeader, ProjectIcon, Skeleton } from "../components/ui";
import { returnAfterSignIn, useAuth } from "../lib/auth";
import { CONTENT, labelize, loaderLabel } from "../lib/content";
import { formatDate } from "../lib/format";
import { renderMarkdown } from "../lib/html";
import { tr } from "../lib/i18n";
import { Link } from "../lib/router";
import { useAsync } from "../lib/useAsync";
import { releasesDesc } from "../lib/versions";
import { LINK_LABEL } from "./Upload";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function range(versions: string[]) {
  const r = releasesDesc(versions);
  return r.length === 1 ? r[0] : `${r[r.length - 1]} – ${r[0]}`;
}

export function Review() {
  const auth = useAuth();
  const uid = auth.user?.id;
  const [moderator, setModerator] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    setModerator(null);
    isModerator(uid).then((m) => live && setModerator(m));
    return () => {
      live = false;
    };
  }, [uid]);
  const [reload, setReload] = useState(0);
  const queue = useAsync(() => (moderator ? reviewQueue() : Promise.resolve([] as ReviewItem[])), [moderator, reload]);

  let body: React.ReactNode;
  if (!uploadsEnabled) body = <Empty title={tr("Accounts aren't set up on this site yet.")} />;
  else if (auth.status === "loading" || (uid && moderator === null)) body = <Skeleton className="h-48" />;
  else if (!uid) {
    body = (
      <Empty title={tr("Sign in to review uploads")}>
        <Link to="/signin" className="btn btn-primary mt-3" onClick={() => returnAfterSignIn("/review")}>
          {tr("Sign in")}
        </Link>
      </Empty>
    );
  } else if (!moderator) {
    body = <Empty title={tr("Only moderators can review uploads")}>{tr("The site owner adds moderators in Supabase. The steps are at the top of supabase/uploads.sql.")}</Empty>;
  } else if (queue.loading && !queue.data) {
    body = (
      <div className="space-y-4">
        <Skeleton className="h-40" />
        <Skeleton className="h-40" />
      </div>
    );
  } else if (queue.error) body = <Notice tone="error">{queue.error}</Notice>;
  else if (!queue.data?.length) {
    body = (
      <Empty title={tr("Nothing to review")} icon={<CircleCheck size={28} strokeWidth={1.5} />}>
        {tr("New uploads show up here.")}
      </Empty>
    );
  } else {
    body = (
      <div className="space-y-4">
        {queue.data.map((item) => (
          <ReviewCard key={`${item.project.id}-${item.versions.map((v) => v.id).join()}`} item={item} onDone={() => setReload((n) => n + 1)} />
        ))}
      </div>
    );
  }

  return (
    <div className="max-w-4xl">
      <PageHeader
        title={tr("Review uploads")}
        subtitle={tr("Check every project and file before it goes live. Download each file and scan it before approving.")}
        actions={
          moderator ? (
            <button className="btn" onClick={() => setReload((n) => n + 1)} disabled={queue.loading}>
              <RefreshCw size={13} /> {tr("Refresh")}
            </button>
          ) : undefined
        }
      />
      {body}
    </div>
  );
}

function ReviewCard({ item, onDone }: { item: ReviewItem; onDone: () => void }) {
  const { project: p, versions, isNew } = item;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDescription, setShowDescription] = useState(false);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onDone();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  const hasNote = () => {
    if (note.trim()) return true;
    setError(tr("Write a note saying what needs to change, so the author can fix it."));
    return false;
  };
  const links = LINK_KEYS.flatMap((k) => {
    const url = safeLink(p.links?.[k]);
    return url ? [{ k, url }] : [];
  });

  return (
    <article className="panel p-4">
      <div className="flex flex-wrap items-start gap-3">
        <ProjectIcon src={iconUrl(p.icon_path)} alt="" size={56} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[16px] font-semibold">{p.title}</h2>
            <span className="badge">{isNew ? tr("New project") : tr("New files")}</span>
          </div>
          <p className="text-[12px] text-muted">
            {tr("by {a}", { a: p.author })} · {CONTENT[p.type].singular} · <span className="font-mono">{p.slug}</span> ·{" "}
            {formatDate(isNew ? p.created_at : (versions[0]?.created_at ?? p.created_at))}
          </p>
          <p className="mt-2 text-[13px] text-fg">{p.summary}</p>
        </div>
        {!isNew && (
          <Link to={`/project/neptune/${p.slug}`} className="btn">
            <ExternalLink size={13} /> {tr("Open page")}
          </Link>
        )}
      </div>

      {isNew && (
        <div className="mt-3 space-y-2 text-[12px] text-muted">
          <div className="flex flex-wrap gap-1">
            {p.loaders.map((l) => (
              <span key={l} className="chip">
                {loaderLabel(l)}
              </span>
            ))}
            {p.game_versions.length > 0 && <span className="chip">{range(p.game_versions)}</span>}
            {p.categories.map((c) => (
              <span key={c} className="chip">
                {labelize(c)}
              </span>
            ))}
            {p.license && <span className="chip">{p.license}</span>}
          </div>
          {links.length > 0 && (
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {links.map(({ k, url }) => (
                <a key={k} href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-accent" title={url}>
                  {LINK_LABEL[k]} <ExternalLink size={11} />
                </a>
              ))}
            </div>
          )}
          <button type="button" className="btn btn-ghost -ml-2 h-7" onClick={() => setShowDescription((s) => !s)}>
            <Eye size={13} /> {showDescription ? tr("Hide description") : tr("Show description")}
          </button>
          {showDescription && (
            <div className="rounded-xl border border-line bg-surface-2 p-3">
              {p.description.trim() ? (
                <article className="prose-body" dangerouslySetInnerHTML={{ __html: renderMarkdown(p.description) }} />
              ) : (
                <p className="text-faint">{tr("No description.")}</p>
              )}
            </div>
          )}
        </div>
      )}

      <ul className="mt-3 divide-y divide-line rounded-lg border border-line">
        {versions.length === 0 && <li className="px-3 py-2 text-[12px] text-faint">{tr("No files uploaded yet.")}</li>}
        {versions.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 text-[12px]">
            <FileArchive size={14} className="text-faint" />
            <span className="font-medium text-fg">{v.version_number}</span>
            {v.title && <span className="text-muted">{v.title}</span>}
            <span className="chip capitalize">{v.channel}</span>
            <span className="min-w-0 truncate text-muted">
              {v.file_name} · {formatSize(v.file_size)}
            </span>
            {v.sha1 && (
              <span className="font-mono text-[11px] text-faint" title={v.sha1}>
                SHA-1 {v.sha1.slice(0, 12)}…
              </span>
            )}
            <span className="ml-auto flex flex-wrap gap-1.5">
              <button
                className="btn h-7"
                disabled={busy}
                onClick={() => downloadHostedFile(v.id, v.file_path, v.file_name, false).catch((e) => setError(errorText(e)))}
              >
                <Download size={13} /> {tr("Download to check")}
              </button>
              {!isNew && (
                <>
                  <button className="btn btn-success h-7" disabled={busy} onClick={() => act(() => reviewVersion(v, "approved", ""))}>
                    <Check size={13} /> {tr("Approve")}
                  </button>
                  <button className="btn btn-danger h-7" disabled={busy} onClick={() => hasNote() && act(() => reviewVersion(v, "rejected", note))}>
                    <Undo2 size={13} /> {tr("Reject")}
                  </button>
                </>
              )}
            </span>
            {v.changelog.trim() && <p className="w-full whitespace-pre-line text-muted">{v.changelog}</p>}
          </li>
        ))}
      </ul>

      <div className="mt-3 space-y-2">
        <textarea
          className="input"
          rows={2}
          maxLength={1000}
          placeholder={isNew ? tr("Note to the author (needed to ask for changes)") : tr("Note to the author (needed to reject a file)")}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        {error && <Notice tone="error">{error}</Notice>}
        {isNew && (
          <div className="flex flex-wrap gap-2">
            <button
              className="btn btn-success"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await reviewProject(p, "approved", "");
                  for (const v of versions) await reviewVersion(v, "approved", "");
                })
              }
            >
              <Check size={14} /> {versions.length ? tr("Approve project and files") : tr("Approve project")}
            </button>
            <button className="btn btn-danger" disabled={busy} onClick={() => hasNote() && act(() => reviewProject(p, "rejected", note))}>
              <Undo2 size={14} /> {tr("Ask for changes")}
            </button>
            <button
              className="btn btn-ghost ml-auto"
              disabled={busy}
              onClick={() => confirm(tr("Delete {a} and its files for good?", { a: p.title })) && act(() => deleteProject({ ...p, versions }))}
            >
              <Trash size={14} /> {tr("Delete")}
            </button>
          </div>
        )}
      </div>
    </article>
  );
}
