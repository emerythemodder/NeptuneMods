import { BarChart3, Bookmark, Cloud, CloudOff, Download, LogOut, Pencil, Search, Settings, ShieldCheck, Upload, User, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { isModerator } from "../api/uploads";
import { CONTENT, EDITIONS, isContentType, typesFor } from "../lib/content";
import { Link, navigate, useRoute } from "../lib/router";
import { profileStore, settingsStore } from "../lib/store";
import { accountsEnabled, signOut, useAuth } from "../lib/auth";
import { useSyncStatus } from "../lib/sync";
import { Avatar, displayName } from "./Avatar";
import { tr } from "../lib/i18n";
import { BubbleLogo } from "./BubbleLogo";

export function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2 shrink-0 text-fg">
      <BubbleLogo size={26} />
      <span className="font-semibold tracking-tight text-[15px]">{tr("Neptune")}</span>
    </Link>
  );
}

function SearchBox({ className = "" }: { className?: string }) {
  const { segments, query } = useRoute();
  const onBrowse = segments[0] === "browse" && isContentType(segments[1] ?? "");
  const { edition } = settingsStore.use();
  const q = onBrowse ? (query.get("q") ?? "") : "";
  const [value, setValue] = useState(q);
  useEffect(() => {
    setValue(q);
  }, [q]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const type = onBrowse ? segments[1] : typesFor(settingsStore.get().edition)[0];
    const next = Object.fromEntries(onBrowse ? query : []);
    navigate(`/browse/${type}`, { ...next, q: value.trim(), page: undefined });
  };

  return (
    <form onSubmit={submit} className={`relative ${className}`} role="search">
      <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={
          onBrowse
            ? tr("Search {a}", { a: CONTENT[segments[1] as keyof typeof CONTENT].label.toLowerCase() })
            : edition === "bedrock"
              ? tr("Search add-ons, maps, skins…")
              : tr("Search mods, modpacks, shaders…")
        }
        className="input pl-8 pr-8"
        aria-label={tr("Search")}
      />
      {value && (
        <button
          type="button"
          onClick={() => {
            setValue("");
            if (onBrowse) navigate(`/browse/${segments[1]}`, { ...Object.fromEntries(query), q: undefined, page: undefined });
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-faint hover:text-fg"
          aria-label={tr("Clear search")}
        >
          <X size={14} />
        </button>
      )}
    </form>
  );
}

const SYNC_LABEL = { off: "", loading: tr("Syncing…"), saving: tr("Saving…"), saved: tr("Synced to your account"), error: tr("Couldn't sync. Changes are kept here.") };

function UserMenu() {
  const profile = profileStore.use();
  const auth = useAuth();
  const sync = useSyncStatus();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { path } = useRoute();
  useEffect(() => {
    setOpen(false);
  }, [path]);
  const [moderator, setModerator] = useState(false);
  useEffect(() => {
    let live = true;
    isModerator(auth.user?.id).then((m) => live && setModerator(m));
    return () => {
      live = false;
    };
  }, [auth.user?.id]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const items: [string, string, ReactNode][] = [
    ["/profile", tr("Profile"), <User size={14} />],
    ["/profile/edit", tr("Customize profile"), <Pencil size={14} />],
    ["/collections", tr("Collections"), <Bookmark size={14} />],
    ["/publish", tr("Publish a project"), <Upload size={14} />],
    ["/download", tr("Download the launcher"), <Download size={14} />],
    ["/stats", tr("Creator stats"), <BarChart3 size={14} />],
    ["/settings", tr("Settings"), <Settings size={14} />],
  ];
  if (moderator) items.splice(4, 0, ["/review", tr("Review uploads"), <ShieldCheck size={14} />]);

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className="flex items-center rounded-full" aria-label={tr("Account menu")} aria-expanded={open}>
        <Avatar profile={profile} size={30} />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-2 w-56 panel menu shadow-xl shadow-black/20 z-50">
          <div className="px-3 py-2 border-b border-line mb-1">
            <div className="font-medium text-fg truncate">{displayName(profile)}</div>
            {auth.user?.email ? (
              <div className="text-[12px] text-muted truncate">{auth.user.email}</div>
            ) : (
              profile.handle && <div className="text-[12px] text-muted truncate">@{profile.handle}</div>
            )}
            {sync !== "off" && (
              <div className={`mt-1 flex items-center gap-1 text-[11px] ${sync === "error" ? "text-red-400" : "text-faint"}`}>
                {sync === "error" ? <CloudOff size={11} /> : <Cloud size={11} />}
                {SYNC_LABEL[sync]}
              </div>
            )}
          </div>
          {items.map(([to, label, icon]) => (
            <Link key={to} to={to} className="menu-item">
              {icon}
              {label}
            </Link>
          ))}
          {auth.status === "signed-in" && (
            <button
              onClick={() => signOut()}
              className="menu-item mt-1"
            >
              <LogOut size={14} /> {" "}{tr("Sign out")}</button>
          )}
        </div>
      )}
    </div>
  );
}

function TypeNav() {
  const { segments } = useRoute();
  const settings = settingsStore.use();
  const active = segments[0] === "browse" && isContentType(segments[1] ?? "") ? segments[1] : null;
  // On a browse page the edition follows the page; elsewhere it's the last one picked.
  const edition = active ? CONTENT[active as keyof typeof CONTENT].edition : settings.edition;
  return (
    <nav className="type-nav scroll-x -mb-px flex items-center gap-1 overflow-x-auto" aria-label={tr("Content types")}>
      <div className="seg mr-2 shrink-0" role="group" aria-label={tr("Edition")}>
        {EDITIONS.map((e) => (
          <button
            key={e.value}
            onClick={() => {
              settingsStore.set((s) => ({ ...s, edition: e.value }));
              if (e.value !== edition) navigate(`/browse/${typesFor(e.value)[0]}`);
            }}
            aria-pressed={edition === e.value}
          >
            {e.label}
          </button>
        ))}
      </div>
      {typesFor(edition).map((t) => (
        <Link
          key={t}
          to={`/browse/${t}`}
          aria-current={active === t ? "page" : undefined}
          className={`whitespace-nowrap px-2.5 py-2.5 text-[13px] ${active === t ? "font-medium" : "text-muted hover:text-fg"}`}
        >
          {CONTENT[t].label}
        </Link>
      ))}
    </nav>
  );
}

/** True while the page is being scrolled down past the top, so phones can tuck the header away. */
function useScrollingDown() {
  const [down, setDown] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (Math.abs(y - last) < 6) return;
      setDown(y > last && y > 120);
      last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return down;
}

export function Layout({ children }: { children: ReactNode }) {
  const auth = useAuth();
  // On phones the three-row header slides away while you read and comes back when you scroll up.
  const tuckHeader = useScrollingDown();
  return (
    <div className="flex min-h-screen flex-col">
      <header className={`sticky top-0 z-40 border-b border-line bg-bg/90 backdrop-blur transition-transform duration-300 ${tuckHeader ? "max-sm:-translate-y-full" : ""}`}>
        <div className="mx-auto max-w-6xl px-4">
          <div className="flex h-14 items-center gap-4">
            <Logo />
            <SearchBox className="hidden sm:block flex-1 max-w-lg" />
            <div className="ml-auto flex items-center gap-1">
              <Link to="/download" className="btn mr-1 hidden md:inline-flex">
                <Download size={14} /> {" "}{tr("Get the app")}</Link>
              <Link to="/publish" className="btn mr-1 hidden lg:inline-flex">
                <Upload size={14} /> {" "}{tr("Publish")}</Link>
              <Link to="/collections" className="btn btn-ghost btn-icon" title={tr("Collections")} aria-label={tr("Collections")}>
                <Bookmark size={16} />
              </Link>
              {accountsEnabled && auth.status === "signed-out" && (
                <Link to="/signin" className="btn btn-primary mr-1">
                  {tr("Sign in")}</Link>
              )}
              <UserMenu />
            </div>
          </div>
          <SearchBox className="sm:hidden pb-2" />
          <TypeNav />
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">{children}</main>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-5 text-[12px] text-faint">
          <span>{tr("Project data from GitHub, Modrinth and CurseForge.")}</span>
          <span>{tr("Not affiliated with Mojang, Modrinth or CurseForge.")}</span>
        </div>
      </footer>
    </div>
  );
}
