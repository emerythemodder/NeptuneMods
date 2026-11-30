import { useEffect } from "react";
import { Shell } from "./components/Shell";
import { Accounts } from "./pages/Accounts";
import { Discover } from "./pages/Discover";
import { Home } from "./pages/Home";
import { InstancePage } from "./pages/InstancePage";
import { Library } from "./pages/Library";
import { ProjectView } from "./pages/ProjectView";
import { SettingsPage } from "./pages/SettingsPage";
import type { Source } from "./shared/api/types";
import { bridge } from "./bridge";
import { go, navStore, refreshAccounts, refreshInstances, refreshSettings, startEventFeed } from "./state";
import { tr } from "./shared/lib/i18n";

export function App() {
  const nav = navStore.use();
  const view = nav.stack[nav.index];

  useEffect(() => {
    startEventFeed();
    refreshInstances();
    refreshAccounts();
    refreshSettings();
    // A .neptunepack opened from Explorer.
    return bridge.modpacks.onOpened(async (r) => {
      if (r.error) return alert(tr("Couldn't open the modpack: {a}", { a: r.error }));
      await refreshInstances();
      if (r.instanceId) go({ name: "instance", id: r.instanceId });
    });
  }, []);

  return (
    <Shell>
      {view.name === "home" && <Home />}
      {view.name === "library" && <Library />}
      {view.name === "discover" && (
        <Discover key={`${nav.index}`} initialType={view.type} initialInstanceId={view.instanceId} initialQuery={view.query} />
      )}
      {view.name === "project" && <ProjectView key={`${view.source}:${view.id}`} source={view.source as Source} id={view.id} type={view.type} instanceId={view.instanceId} />}
      {view.name === "instance" && <InstancePage key={view.id} id={view.id} tab={view.tab} />}
      {view.name === "accounts" && <Accounts />}
      {view.name === "settings" && <SettingsPage />}
    </Shell>
  );
}
