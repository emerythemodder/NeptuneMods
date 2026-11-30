import { X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { bridge, call, type Loader } from "../bridge";
import { refreshInstances, settingsStore } from "../state";
import { Notice, Select } from "./ui";
import { tr } from "../shared/lib/i18n";

const LOADERS: { value: Loader; label: string; hint: string }[] = [
  { value: "vanilla", label: "Vanilla", hint: tr("The game as Mojang ships it.") },
  { value: "fabric", label: "Fabric", hint: tr("The most popular mod loader for performance and utility mods.") },
  { value: "quilt", label: "Quilt", hint: tr("A Fabric fork that also runs most Fabric mods.") },
  { value: "forge", label: "Forge", hint: tr("The classic mod loader, home of most big content mods.") },
  { value: "neoforge", label: "NeoForge", hint: tr("Forge's community fork. Most new big mods use it.") },
];

export function NewInstance({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [versions, setVersions] = useState<string[]>([]);
  const [mcVersion, setMcVersion] = useState("");
  const [loader, setLoader] = useState<Loader>("fabric");
  const [name, setName] = useState("");
  const [nameEdited, setNameEdited] = useState(false);
  const [supported, setSupported] = useState<boolean | null>(true);
  const [memoryGb, setMemoryGb] = useState(Math.round(settingsStore.get().defaultMemoryMb / 1024));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const label = LOADERS.find((l) => l.value === loader)!;

  useEffect(() => {
    call(bridge.versions.minecraft()).then(
      (v) => {
        setVersions(v);
        setMcVersion(v[0] ?? "");
      },
      (e) => setError(tr("Couldn't load Minecraft versions: {a}", { a: e.message })),
    );
  }, []);

  useEffect(() => {
    if (!nameEdited && mcVersion) setName(`${label.label} ${mcVersion}`);
  }, [mcVersion, label.label, nameEdited]);

  // Loaders don't always support a brand-new version on day one.
  useEffect(() => {
    if (loader === "vanilla" || !mcVersion) return setSupported(true);
    setSupported(null);
    call(bridge.versions.loaders(loader, mcVersion)).then(
      (v) => setSupported(v.length > 0),
      () => setSupported(false),
    );
  }, [loader, mcVersion]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const inst = await call(bridge.instances.create({ name, mcVersion, loader, memoryMb: memoryGb * 1024 }));
      await refreshInstances();
      onCreated(inst.id);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onMouseDown={onClose}>
      <form onSubmit={submit} onMouseDown={(e) => e.stopPropagation()} className="panel w-full max-w-md space-y-4 p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-semibold">{tr("New instance")}</h2>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label={tr("Close")}>
            <X size={16} />
          </button>
        </div>
        <label className="block">
          <span className="label">{tr("Minecraft version")}</span>
          <Select value={mcVersion} onChange={(e) => setMcVersion(e.target.value)} disabled={!versions.length}>
            {versions.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </Select>
        </label>
        <div>
          <span className="label">{tr("Mod loader")}</span>
          <div className="grid grid-cols-5 gap-1.5">
            {LOADERS.map((l) => (
              <button
                key={l.value}
                type="button"
                onClick={() => setLoader(l.value)}
                className={`rounded-md border px-2 py-1.5 text-[13px] ${loader === l.value ? "border-accent bg-accent-soft text-fg" : "border-line text-muted hover:text-fg"}`}
              >
                {l.label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[12px] text-faint">{label.hint}</p>
          {supported === false && (
            <div className="mt-2">
              <Notice tone="error">{label.label} {" "}{tr("doesn't support Minecraft")}{" "}{mcVersion} {" "}{tr("yet. Pick an earlier version.")}</Notice>
            </div>
          )}
        </div>
        <label className="block">
          <span className="label">{tr("Name")}</span>
          <input
            className="input"
            value={name}
            maxLength={60}
            onChange={(e) => {
              setName(e.target.value);
              setNameEdited(true);
            }}
          />
        </label>
        <label className="block">
          <span className="label flex justify-between">
            {tr("Memory")}{" "}<span className="num text-fg">{memoryGb} {" "}{tr("GB")}</span>
          </span>
          <input type="range" min={2} max={16} value={memoryGb} onChange={(e) => setMemoryGb(Number(e.target.value))} className="w-full accent-[var(--accent)]" />
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>
            {tr("Cancel")}</button>
          <button className="btn btn-primary" disabled={busy || !mcVersion || !name.trim() || supported !== true}>
            {busy ? tr("Creating…") : tr("Create")}
          </button>
        </div>
      </form>
    </div>
  );
}
