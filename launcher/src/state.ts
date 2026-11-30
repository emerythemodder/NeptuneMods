import { useSyncExternalStore } from "react";
import { bridge, call, type Account, type Instance, type Progress, type Settings } from "./bridge";
import { tr } from "./shared/lib/i18n";

function store<T>(initial: T) {
  let value = initial;
  const ls = new Set<() => void>();
  return {
    get: () => value,
    set(next: T | ((v: T) => T)) {
      value = typeof next === "function" ? (next as (v: T) => T)(value) : next;
      ls.forEach((l) => l());
    },
    use: () =>
      useSyncExternalStore(
        (l) => {
          ls.add(l);
          return () => ls.delete(l);
        },
        () => value,
      ),
  };
}

export const instancesStore = store<Instance[] | null>(null);
export const accountsStore = store<{ active: string | null; list: Account[]; configured: boolean; devOffline: boolean } | null>(null);
export const progressStore = store<Record<string, Progress | undefined>>({});
export const runningStore = store<Record<string, boolean>>({});
export const logsStore = store<Record<string, string[]>>({});
/** Errors from starting a game, shown on the instance until the next attempt. */
export const launchErrorStore = store<Record<string, { message: string; code?: string } | undefined>>({});

const MAX_LOG_LINES = 3000;

export async function refreshInstances() {
  const list = await call(bridge.instances.list());
  instancesStore.set(list);
  runningStore.set(Object.fromEntries(list.map((i) => [i.id, Boolean(i.running)])));
}

export async function refreshAccounts() {
  accountsStore.set(await call(bridge.accounts.list()));
}

export function activeAccount(): Account | null {
  const a = accountsStore.get();
  return a?.list.find((x) => x.uuid === a.active) ?? null;
}

/** Subscribes once to the back end's game events. */
export function startEventFeed() {
  bridge.game.onProgress((p) => progressStore.set((s) => ({ ...s, [p.id]: p })));
  bridge.game.onLog(({ id, line }) =>
    logsStore.set((s) => {
      const lines = s[id] ?? [];
      const next = lines.length >= MAX_LOG_LINES ? lines.slice(-MAX_LOG_LINES + 1) : lines.slice();
      next.push(line);
      return { ...s, [id]: next };
    }),
  );
  bridge.game.onState(({ id, running }) => {
    runningStore.set((s) => ({ ...s, [id]: running }));
    if (!running) progressStore.set((s) => ({ ...s, [id]: undefined }));
    refreshInstances();
  });
}

export async function launch(id: string) {
  launchErrorStore.set((s) => ({ ...s, [id]: undefined }));
  logsStore.set((s) => ({ ...s, [id]: [] }));
  progressStore.set((s) => ({ ...s, [id]: { id, stage: tr("Getting ready"), done: 0, total: 1 } }));
  try {
    await call(bridge.game.play(id));
  } catch (e) {
    const err = e as { message: string; code?: string };
    launchErrorStore.set((s) => ({ ...s, [id]: { message: err.message, code: err.code } }));
  } finally {
    progressStore.set((s) => ({ ...s, [id]: undefined }));
  }
}

export const headUrl = (uuid: string, size = 64) => `https://mc-heads.net/avatar/${uuid}/${size}`;

export const settingsStore = store<Settings>({ defaultMemoryMb: 4096, openLogsOnLaunch: true, closeOnLaunch: false, bubbles: true, desktopBubbles: true });

export async function refreshSettings() {
  settingsStore.set(await call(bridge.settings.get()));
}

// Screens and a back/forward history, like a browser.
export type View =
  | { name: "home" }
  | { name: "library" }
  | { name: "discover"; type?: string; instanceId?: string; query?: string }
  | { name: "project"; source: string; id: string; type: string; instanceId?: string }
  | { name: "instance"; id: string; tab?: "content" | "worlds" | "logs" | "settings" }
  | { name: "accounts" }
  | { name: "settings" };

export const navStore = store<{ stack: View[]; index: number }>({ stack: [{ name: "home" }], index: 0 });

export const currentView = () => {
  const n = navStore.get();
  return n.stack[n.index];
};

export function go(view: View) {
  navStore.set((n) => ({ stack: [...n.stack.slice(0, n.index + 1), view], index: n.index + 1 }));
}

/** Replaces the current screen without adding history (e.g. switching tabs). */
export function replace(view: View) {
  navStore.set((n) => ({ stack: n.stack.map((v, i) => (i === n.index ? view : v)), index: n.index }));
}

export const back = () => navStore.set((n) => ({ ...n, index: Math.max(0, n.index - 1) }));
export const forward = () => navStore.set((n) => ({ ...n, index: Math.min(n.stack.length - 1, n.index + 1) }));

export function formatPlayTime(ms = 0): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return tr("Not played yet");
  if (min < 60) return tr("{a} min", { a: min });
  const h = Math.floor(min / 60);
  return h === 1 ? tr("1 hour") : tr("{a} hours", { a: h });
}
