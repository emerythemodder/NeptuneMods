import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  FolderInput,
  Home,
  Library,
  Minus,
  Plus,
  Settings,
  Square,
  X,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { LOADER_LABEL, bridge, call } from "../bridge";
import {
  accountsStore,
  activeAccount,
  back,
  currentView,
  forward,
  go,
  headUrl,
  instancesStore,
  navStore,
  refreshInstances,
  runningStore,
  type View,
} from "../state";
import { InstanceIcon } from "./InstanceIcon";
import { NewInstance } from "./NewInstance";
import { tr } from "../shared/lib/i18n";
import { BubbleLogo } from "./BubbleLogo";

function RailButton({
  active,
  label,
  onClick,
  children,
}: {
  active?: boolean;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`group relative flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
        active
          ? "bg-accent text-accent-fg"
          : "text-muted hover:bg-surface-2 hover:text-fg"
      }`}
    >
      {children}
      <span className="pointer-events-none absolute left-12 z-50 hidden whitespace-nowrap rounded-md border border-line bg-surface px-2 py-1 text-[12px] text-fg shadow-lg group-hover:block">
        {label}
      </span>
    </button>
  );
}

/** Minimize / maximize / close, drawn by us because the window has no system title bar. */
function WindowButtons() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    call(bridge.frame.isMaximized()).then(setMaximized, () => {});
    return bridge.frame.onState((s) => setMaximized(s.maximized));
  }, []);
  const cls =
    "flex h-full w-12 items-center justify-center text-muted transition-colors hover:bg-surface-2 hover:text-fg";
  return (
    <div className="flex h-full">
      <button
        className={`${cls} caption-btn caption-min`}
        onClick={() => bridge.frame.minimize()}
        aria-label={tr("Minimize")}
      >
        <Minus size={15} />
      </button>
      <button
        className={`${cls} caption-btn caption-max`}
        onClick={() => bridge.frame.toggleMaximize()}
        aria-label={maximized ? tr("Restore") : tr("Maximize")}
      >
        {maximized ? (
          <Copy size={12} className="-scale-x-100" />
        ) : (
          <Square size={12} />
        )}
      </button>
      <button
        className={`${cls} caption-btn caption-close`}
        onClick={() => bridge.frame.close()}
        aria-label={tr("Close")}
      >
        <X size={16} />
      </button>
    </div>
  );
}

function titleFor(view: View, names: Record<string, string>): string {
  switch (view.name) {
    case "home":
      return tr("Home");
    case "library":
      return tr("Library");
    case "discover":
      return tr("Discover");
    case "project":
      return tr("Discover");
    case "instance":
      return names[view.id] ?? tr("Instance");
    case "accounts":
      return tr("Accounts");
    case "settings":
      return tr("Settings");
  }
}

export function Shell({ children }: { children: ReactNode }) {
  const view = currentView();
  const nav = navStore.use();
  const instances = instancesStore.use() ?? [];
  const running = runningStore.use();
  accountsStore.use();
  const account = activeAccount();
  const [creating, setCreating] = useState(false);

  const recent = [...instances]
    .sort((a, b) =>
      (b.lastPlayed ?? b.created).localeCompare(a.lastPlayed ?? a.created),
    )
    .slice(0, 6);
  const runningList = instances.filter((i) => running[i.id]);
  const names = Object.fromEntries(instances.map((i) => [i.id, i.name]));
  const section = view.name === "project" ? "discover" : view.name;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-bg text-fg">
      {/* Title bar: drags the window, holds navigation and the window buttons. */}
      <header className="drag flex h-11 shrink-0 items-center border-b border-line bg-surface">
        <button
          onClick={() => go({ name: "home" })}
          className="flex h-full w-16 shrink-0 items-center justify-center"
          title="Neptune"
          aria-label={tr("Home")}
        >
          <BubbleLogo size={26} />
        </button>
        <div className="flex items-center gap-1 pl-1">
          <button
            className="btn btn-ghost btn-icon h-7 w-7"
            onClick={back}
            disabled={nav.index === 0}
            aria-label={tr("Back")}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            className="btn btn-ghost btn-icon h-7 w-7"
            onClick={forward}
            disabled={nav.index >= nav.stack.length - 1}
            aria-label={tr("Forward")}
          >
            <ChevronRight size={16} />
          </button>
        </div>
        <span className="ml-2 truncate text-[13px] font-semibold">{tr("Neptune")}</span>
        <span className="mx-2 text-faint">/</span>
        <span className="truncate text-[13px] text-muted">
          {titleFor(view, names)}
        </span>
        <div className="flex-1" />
        <button
          onClick={() =>
            runningList[0] &&
            go({ name: "instance", id: runningList[0].id, tab: "logs" })
          }
          className="mr-3 flex items-center gap-1.5 rounded-full border border-line px-2.5 py-0.5 text-[12px] text-muted"
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${runningList.length ? "bg-emerald-500" : "bg-faint"}`}
          />
          {runningList.length
            ? tr("{a} running", { a: runningList.length })
            : tr("No instances running")}
        </button>
        <button
          onClick={() => go({ name: "accounts" })}
          className="mr-2 flex items-center gap-2 rounded-md px-2 py-1 hover:bg-surface-2"
          title={tr("Accounts")}
        >
          {account ? (
            <img
              src={headUrl(account.uuid, 32)}
              alt=""
              width={20}
              height={20}
              className="rounded"
              style={{ imageRendering: "pixelated" }}
            />
          ) : (
            <span className="avatar-bubble h-5 w-5 rounded-full text-[9px]">
              <BubbleLogo size={20} seed={0.61} className="absolute inset-0" />
              <span className="relative">PL</span>
            </span>
          )}
          <span className="max-w-28 truncate text-[12px]">
            {account?.name ?? tr("Sign in")}
          </span>
        </button>
        <WindowButtons />
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Icon rail */}
        <aside className="flex w-16 shrink-0 flex-col items-center gap-1.5 border-r border-line bg-surface py-3">
          <RailButton
            label={tr("Home")}
            active={section === "home"}
            onClick={() => go({ name: "home" })}
          >
            <Home size={18} />
          </RailButton>
          <RailButton
            label={tr("Discover")}
            active={section === "discover"}
            onClick={() => go({ name: "discover" })}
          >
            <Compass size={18} />
          </RailButton>
          <RailButton
            label={tr("Library")}
            active={section === "library"}
            onClick={() => go({ name: "library" })}
          >
            <Library size={18} />
          </RailButton>
          <div className="my-2 h-px w-8 bg-line" />
          {recent.map((i) => (
            <button
              key={i.id}
              onClick={() => go({ name: "instance", id: i.id })}
              title={i.name}
              aria-label={i.name}
              className={`relative rounded-xl p-0.5 ${view.name === "instance" && view.id === i.id ? "ring-2 ring-accent" : "hover:ring-2 hover:ring-line-strong"}`}
            >
              <InstanceIcon inst={i} size={36} />
              {running[i.id] && (
                <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-surface bg-emerald-500" />
              )}
            </button>
          ))}
          <RailButton label={tr("New instance")} onClick={() => setCreating(true)}>
            <Plus size={18} />
          </RailButton>
          <div className="flex-1" />
          <RailButton
            label={tr("Settings")}
            active={section === "settings"}
            onClick={() => go({ name: "settings" })}
          >
            <Settings size={18} />
          </RailButton>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1">
            <main className="min-w-0 flex-1 overflow-y-auto">
              <div className="mx-auto max-w-5xl px-6 py-6">{children}</div>
            </main>

            {/* Right panel */}
            <aside className="hidden w-72 shrink-0 space-y-4 overflow-y-auto border-l border-line p-4 xl:block">
              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">
                  {tr("Playing as")}</p>
                <button
                  onClick={() => go({ name: "accounts" })}
                  className="panel flex w-full items-center gap-3 p-3 text-left hover:border-line-strong"
                >
                  {account ? (
                    <img
                      src={headUrl(account.uuid, 64)}
                      alt=""
                      width={36}
                      height={36}
                      className="rounded-md"
                      style={{ imageRendering: "pixelated" }}
                    />
                  ) : (
                    <div className="h-9 w-9 rounded-md bg-surface-2" />
                  )}
                  <div className="min-w-0">
                    <div className="truncate font-semibold">
                      {account?.name ?? tr("Not signed in")}
                    </div>
                    <div className="text-[12px] text-faint">
                      {account
                        ? account.offline
                          ? tr("Offline player (dev)")
                          : tr("Minecraft account")
                        : tr("Sign in with Microsoft")}
                    </div>
                  </div>
                </button>
              </div>

              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">
                  {tr("Running")}</p>
                {runningList.length === 0 ? (
                  <p className="text-[12px] text-faint">
                    {tr("Nothing running. Press Play on an instance.")}</p>
                ) : (
                  <div className="space-y-2">
                    {runningList.map((i) => (
                      <div
                        key={i.id}
                        className="panel flex items-center gap-2.5 p-2.5"
                      >
                        <InstanceIcon inst={i} size={30} />
                        <button
                          className="min-w-0 flex-1 text-left"
                          onClick={() =>
                            go({ name: "instance", id: i.id, tab: "logs" })
                          }
                        >
                          <div className="truncate text-[13px] font-medium">
                            {i.name}
                          </div>
                          <div className="text-[11px] text-faint">
                            {LOADER_LABEL[i.loader]} {i.mcVersion}
                          </div>
                        </button>
                        <button
                          className="btn btn-ghost btn-icon"
                          onClick={() => call(bridge.game.stop(i.id))}
                          aria-label={tr("Stop {a}", { a: i.name })}
                        >
                          <Square size={12} className="fill-current" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">
                  {tr("Quick actions")}</p>
                <div className="space-y-1.5">
                  <button
                    className="btn w-full justify-start"
                    onClick={() => setCreating(true)}
                  >
                    <Plus size={14} /> {" "}{tr("New instance")}</button>
                  <button
                    className="btn w-full justify-start"
                    onClick={async () => {
                      const r = await call(bridge.modpacks.import()).catch(
                        () => null,
                      );
                      await refreshInstances();
                      if (r) go({ name: "instance", id: r.instance.id });
                    }}
                  >
                    <FolderInput size={14} /> {" "}{tr("Import modpack file")}</button>
                  <button
                    className="btn w-full justify-start"
                    onClick={() => go({ name: "discover", type: "modpacks" })}
                  >
                    <Compass size={14} /> {" "}{tr("Browse modpacks")}</button>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </div>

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
