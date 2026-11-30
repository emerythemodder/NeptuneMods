// Desktop bubbles. Runs in a transparent, click-through, always-on-top window that covers the screen:
// bubbles are blown out of the launcher window and drift off across the desktop. The cursor pushes them,
// and the window only grabs the mouse while the cursor is over a bubble, so a click there pops it and
// every other click goes to whatever is underneath.
import { initBubbleGL } from "./bubbles";

interface Launcher { x: number; y: number; w: number; h: number; visible: boolean; playing: boolean }
interface Bub { x: number; y: number; r: number; tr: number; vx: number; vy: number; seed: number; pop: number; age: number; life: number }
interface Api { onLauncher(fn: (l: Launcher) => void): () => void; setInteractive(on: boolean): void }

const api = (window as unknown as { desktopBubbles?: Api }).desktopBubbles;
document.documentElement.style.background = "transparent";
document.body.style.cssText = "margin:0;background:transparent;overflow:hidden";
const canvas = document.createElement("canvas");
canvas.style.cssText = "position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none";
document.body.appendChild(canvas);
const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
const g = gl ? initBubbleGL(gl) : null;
if (gl && g) run(gl, g);

function run(gl: WebGLRenderingContext, g: NonNullable<ReturnType<typeof initBubbleGL>>) {
  const { u } = g;
  gl.uniform1f(u.Boost, 1.35);
  gl.uniform1f(u.Tint, 0.1);
  gl.uniform1f(u.Kind, 0);

  let vw = 0, vh = 0;
  const resize = () => {
    vw = window.innerWidth;
    vh = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u.Res, vw, vh);
  };
  resize();
  window.addEventListener("resize", resize);

  let L: Launcher = { x: window.innerWidth / 2 - 620, y: window.innerHeight / 2 - 400, w: 1240, h: 800, visible: true, playing: false };
  api?.onLauncher((l) => { L = l; });

  const rand = Math.random;
  const bubbles: Bub[] = [];
  const target = () => Math.max(8, Math.min(18, Math.round((vw * vh) / 160000)));
  // born inside the top half of the launcher, pushed up and outwards so they float off its edges
  const spawn = (): Bub => {
    const r = 16 + 58 * Math.pow(rand(), 2.2) + (rand() < 0.1 ? 40 : 0);
    const x = L.x + 40 + rand() * Math.max(10, L.w - 80);
    const y = L.y + 30 + rand() * L.h * 0.45;
    const out = (x - (L.x + L.w / 2)) / Math.max(1, L.w / 2);
    return { x, y, r: 2, tr: r, vx: out * (25 + rand() * 45) + (rand() - 0.5) * 20, vy: -(25 + rand() * 45), seed: rand(), pop: 0, age: 0, life: 28 + rand() * 30 };
  };
  let spawnIn = 0.3;

  const pointer = { x: -1e5, y: -1e5, vx: 0, vy: 0, t: 0, on: false };
  let interactive = false;
  const setInteractive = (on: boolean) => {
    if (on === interactive) return;
    interactive = on;
    api?.setInteractive(on);
  };
  const hit = (x: number, y: number) => {
    let h: Bub | null = null;
    for (const b of bubbles) if (b.pop === 0 && Math.hypot(b.x - x, b.y - y) < b.r && (!h || b.r < h.r)) h = b;
    return h;
  };
  const pop = (b: Bub) => {
    b.pop = 0.0001;
    for (const o of bubbles) {
      if (o === b || o.pop > 0) continue;
      const dx = o.x - b.x, dy = o.y - b.y, d = Math.hypot(dx, dy) || 1, reach = b.r * 3 + o.r;
      if (d < reach) { const f = (1 - d / reach) * 260; o.vx += (dx / d) * f; o.vy += (dy / d) * f; }
    }
  };
  window.addEventListener("mousemove", (e) => {
    const now = performance.now(), dt = Math.max(8, now - pointer.t) / 1000;
    if (pointer.on) { pointer.vx = pointer.vx * 0.5 + ((e.clientX - pointer.x) / dt) * 0.5; pointer.vy = pointer.vy * 0.5 + ((e.clientY - pointer.y) / dt) * 0.5; }
    pointer.x = e.clientX; pointer.y = e.clientY; pointer.t = now; pointer.on = true;
    setInteractive(!!hit(e.clientX, e.clientY));
  });
  document.addEventListener("mouseleave", () => { pointer.on = false; setInteractive(false); });
  window.addEventListener("mousedown", (e) => {
    const b = hit(e.clientX, e.clientY);
    if (b) pop(b);
    setInteractive(false);
  });

  const step = (dt: number, t: number) => {
    pointer.vx *= Math.exp(-dt * 5);
    pointer.vy *= Math.exp(-dt * 5);
    const active = L.visible && !L.playing;
    if (!active && interactive) setInteractive(false);
    spawnIn -= dt;
    if (active && spawnIn <= 0 && bubbles.filter((b) => b.pop === 0).length < target()) {
      bubbles.push(spawn());
      spawnIn = 0.9 + rand() * 1.6;
    }
    for (const b of bubbles) {
      if (b.pop > 0) { b.pop += dt / 0.32; continue; }
      b.age += dt;
      b.r += (b.tr - b.r) * Math.min(1, dt * 3);
      const wx = Math.sin(t * 0.5 + b.seed * 40) * 14, wy = -12 + Math.sin(t * 0.7 + b.seed * 23) * 6;
      b.vx += (wx - b.vx) * dt * 0.35;
      b.vy += (wy - b.vy) * dt * 0.35;
      if (pointer.on) {
        const dx = b.x - pointer.x, dy = b.y - pointer.y, d = Math.hypot(dx, dy) || 1, infl = b.r + 130;
        if (d < infl) {
          const f = (1 - d / infl) ** 2;
          b.vx += ((dx / d) * 1500 + pointer.vx * 2.4) * f * dt;
          b.vy += ((dy / d) * 1500 + pointer.vy * 2.4) * f * dt;
        }
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      // Neptune went to the background (or a game started): pop everything fast so nothing lingers over other apps
      if (b.age > b.life || (!active && rand() < dt * 9)) pop(b);
      if (b.y + b.r < -30 || b.x + b.r < -60 || b.x - b.r > vw + 60 || b.y - b.r > vh + 60) b.pop = 1;
    }
    for (let i = 0; i < bubbles.length; i++) {
      const a = bubbles[i];
      if (a.pop) continue;
      for (let j = i + 1; j < bubbles.length; j++) {
        const b = bubbles[j];
        if (b.pop) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, min = a.r + b.r;
        if (d < min) {
          const push = (min - d) * 0.5, nx = dx / d, ny = dy / d, ka = b.r / min, kb = a.r / min;
          a.x -= nx * push * ka; a.y -= ny * push * ka; b.x += nx * push * kb; b.y += ny * push * kb;
          const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (rel < 0) { a.vx += nx * rel * ka; a.vy += ny * rel * ka; b.vx -= nx * rel * kb; b.vy -= ny * rel * kb; }
        }
      }
    }
    for (let i = bubbles.length - 1; i >= 0; i--) if (bubbles[i].pop >= 1) bubbles.splice(i, 1);
    if (interactive && !hit(pointer.x, pointer.y)) setInteractive(false);
  };

  const draw = (t: number) => {
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!g.ready()) return;
    gl.uniform1f(u.T, t);
    for (const b of bubbles) {
      gl.uniform2f(u.C, b.x, b.y);
      gl.uniform1f(u.R, Math.max(b.r, 1));
      gl.uniform1f(u.Seed, b.seed);
      gl.uniform1f(u.Pop, Math.min(b.pop, 1));
      gl.uniform2f(u.Vel, b.vx, b.vy);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  };

  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    step(dt, now / 1000);
    draw(now / 1000);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
