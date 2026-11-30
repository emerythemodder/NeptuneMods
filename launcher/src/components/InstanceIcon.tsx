import { useState } from "react";
import type { Instance } from "../bridge";

export function InstanceIcon({ inst, size = 40 }: { inst: Pick<Instance, "name" | "icon">; size?: number }) {
  const [broken, setBroken] = useState(false);
  const style = { width: size, height: size };
  if (inst.icon && !broken) {
    return <img src={inst.icon} alt="" style={style} className="shrink-0 rounded-lg bg-surface-2 object-cover" onError={() => setBroken(true)} />;
  }
  return (
    <div style={{ ...style, fontSize: size * 0.42 }} className="flex shrink-0 items-center justify-center rounded-lg bg-accent-soft font-semibold text-accent">
      {inst.name.slice(0, 1).toUpperCase()}
    </div>
  );
}
