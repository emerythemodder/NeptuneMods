import { Check, Download as DownloadIcon, ExternalLink, Send, ShieldAlert } from "lucide-react";
import { LAUNCHER_REPO, isLauncherInstaller } from "../config";
import { Notice, Skeleton } from "../components/ui";
import { formatCompact, formatDate } from "../lib/format";
import { useAsync } from "../lib/useAsync";
import { tr } from "../lib/i18n";

interface Release {
  name: string | null;
  tag_name: string;
  html_url: string;
  published_at: string;
  draft: boolean;
  prerelease: boolean;
  assets: { name: string; size: number; download_count: number; browser_download_url: string }[];
}

/** The newest published release that has the installer attached. */
async function latestInstaller() {
  const res = await fetch(`https://api.github.com/repos/${LAUNCHER_REPO}/releases?per_page=20`);
  if (!res.ok) throw new Error(tr("GitHub responded {a}", { a: res.status }));
  const releases: Release[] = await res.json();
  for (const r of releases) {
    if (r.draft) continue;
    const asset = r.assets.find((a) => isLauncherInstaller(a.name));
    if (asset) {
      const downloads = releases.flatMap((x) => x.assets).filter((a) => isLauncherInstaller(a.name)).reduce((n, a) => n + a.download_count, 0);
      return { release: r, asset, downloads };
    }
  }
  return null;
}

const FEATURES = [
  tr("Sign in with Microsoft. Neptune checks you own Minecraft: Java Edition."),
  tr("Separate instances for Vanilla, Fabric, Quilt, Forge and NeoForge, each with its own mods and worlds."),
  tr("Install mods, resource packs and shaders from Neptune, Modrinth and CurseForge, with required dependencies added for you."),
  tr("Downloads the right Java for each Minecraft version automatically."),
  tr("Bedrock add-ons open straight into Minecraft for Windows."),
];

const mb = (bytes: number) => `${Math.round(bytes / 1_000_000)} MB`;

// The launcher is a Windows program, so phones get a note (and a quick way to send the link on).
const ON_PHONE = typeof navigator !== "undefined" && /Android|iPhone|iPod|Mobile/i.test(navigator.userAgent);
const CAN_SHARE = typeof navigator !== "undefined" && typeof navigator.share === "function";

export function Download() {
  const latest = useAsync(latestInstaller, []);
  const info = latest.data;

  return (
    <div className="space-y-10">
      <section className="flex flex-col items-start gap-10 pt-2 sm:pt-6 md:flex-row md:items-center">
        <div className="min-w-0 flex-1">
          <h1 className="text-[28px] font-semibold leading-tight tracking-tight sm:text-[34px]">{tr("Neptune Launcher")}</h1>
          <p className="mt-3 max-w-xl text-muted">
            {tr("A Minecraft launcher with Neptune, Modrinth and CurseForge built in. Make an instance, add mods, and press Play.")}</p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            {latest.loading ? (
              <Skeleton className="h-11 w-56" />
            ) : info ? (
              <a href={info.asset.browser_download_url} className="btn btn-primary h-11 px-5 text-[14px]">
                <DownloadIcon size={16} /> {" "}{tr("Download for Windows")}</a>
            ) : (
              <button className="btn h-11 px-5 text-[14px]" disabled>
                <DownloadIcon size={16} /> {" "}{tr("Not released yet")}</button>
            )}
            {info && (
              <span className="num text-[13px] text-muted">
                {info.release.name || info.release.tag_name} · {mb(info.asset.size)} · {formatDate(info.release.published_at)}
                {info.downloads > 0 && tr(" · {a} downloads", { a: formatCompact(info.downloads) })}
              </span>
            )}
          </div>
          <p className="mt-2 text-[12px] text-faint">{tr("Windows 10 or 11, 64-bit. Java is downloaded for you.")}</p>
          {ON_PHONE && (
            <div className="mt-4 max-w-xl space-y-2">
              <Notice>{tr("The launcher runs on Windows PCs, not phones. Open this page on your computer to download it.")}</Notice>
              {CAN_SHARE && (
                <button className="btn" onClick={() => navigator.share({ title: tr("Neptune Launcher"), url: location.href }).catch(() => undefined)}>
                  <Send size={14} /> {tr("Send this page to my computer")}
                </button>
              )}
            </div>
          )}

          {latest.error && (
            <div className="mt-4 max-w-xl">
              <Notice tone="error">
                {tr("Couldn't check for the latest version (")}{latest.error}).{" "}
                <a href={`https://github.com/${LAUNCHER_REPO}/releases`} className="underline" target="_blank" rel="noreferrer">
                  {tr("See all releases")}</a>
              </Notice>
            </div>
          )}
          {!latest.loading && !latest.error && !info && (
            <div className="mt-4 max-w-xl">
              <Notice>{tr("The first version hasn't been published yet. Check back soon.")}</Notice>
            </div>
          )}
        </div>
      </section>

      <section className="grid gap-8 lg:grid-cols-[1fr_320px]">
        <div>
          <h2 className="mb-3 text-[15px] font-semibold">{tr("What it does")}</h2>
          <ul className="panel divide-y divide-line">
            {FEATURES.map((f) => (
              <li key={f} className="flex items-start gap-3 px-4 py-3 text-[13px]">
                <Check size={15} className="mt-0.5 shrink-0 text-accent" />
                {f}
              </li>
            ))}
          </ul>
        </div>

        <aside className="space-y-4">
          <div className="panel p-4 text-[13px]">
            <h3 className="mb-2 flex items-center gap-2 font-semibold">
              <ShieldAlert size={15} className="text-amber-500" /> {" "}{tr("\"Windows protected your PC\"")}</h3>
            <p className="text-muted">
              {tr("The installer isn't code-signed yet, so Windows may warn you the first time. Click")}{" "}<b className="text-fg">{tr("More info")}</b>{tr(", then")}{" "}
              <b className="text-fg">{tr("Run anyway")}</b>.
            </p>
          </div>
          <a
            href={`https://github.com/${LAUNCHER_REPO}/releases`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-accent"
          >
            {tr("All versions and release notes")}{" "}<ExternalLink size={12} />
          </a>
        </aside>
      </section>
    </div>
  );
}
