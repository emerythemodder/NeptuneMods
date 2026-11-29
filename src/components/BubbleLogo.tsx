import { useEffect, useRef, useState } from "react";
import { startLogo } from "../lib/bubbles";

/** A live GLSL soap bubble (same shader as the floating bubbles), with a still image as fallback. */
export function BubbleLogo({ size = 26, className = "", seed = 0.37 }: { size?: number; className?: string; seed?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const stop = startLogo(ref.current, size, seed);
    if (!stop) setFailed(true);
    return stop ?? undefined;
  }, [size, seed]);
  if (failed) return <img src="./logo.png" alt="" width={size} height={size} className={`shrink-0 ${className}`} />;
  return <canvas ref={ref} aria-hidden="true" style={{ width: size, height: size }} className={`shrink-0 ${className}`} />;
}
