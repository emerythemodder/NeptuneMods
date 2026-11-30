// Interactive WebGL soap bubbles drawn on a transparent overlay (Windows 7 "Bubbles" style).
// Each bubble is shaded in GLSL with two-beam thin-film interference per wavelength, a drifting
// and draining film thickness, Fresnel reflections of the ocean backdrop (front and inner back wall),
// wobbling oscillation modes and a spray ring when it pops. Air bubbles under the waterline get a
// total-internal-reflection rim instead. The cursor pushes bubbles around, clicking pops them and
// clicking empty sky blows a new one.
import { BUBBLE_ENV } from "./bubbleEnv";

const IMG_W = 3840, IMG_H = 2400, HZ_V = 0.4408, WL_V = 0.5375; // backdrop size, horizon & waterline (0..1)
const INTERACTIVE = "a,button,input,textarea,select,label,summary,[role='button'],[role='link'],[role='tab'],[role='menuitem'],[contenteditable='true'],.btn,.chip";
const CHROME = "main,header,footer,aside,nav,.panel";

const VERT = `
attribute vec2 a;
uniform vec2 uC;
uniform float uR;
uniform vec2 uRes;
varying vec2 vP;
void main() {
  vec2 p = uC + a * uR * 1.7;
  vP = p;
  vec2 c = p / uRes * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
}`;

const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vP;
uniform vec2 uC;
uniform float uR, uT, uSeed, uKind, uPop, uHz, uWl, uBoost, uTint;
uniform vec2 uVel;
uniform sampler2D uEnv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 1.7; a *= 0.5; } return s; }
// environment = blurred backdrop: upward directions see the sky, downward ones the sea
vec3 env(vec3 r) {
  float u = 0.5 + clamp(r.x, -1.0, 1.0) * 0.42;
  float v = r.y < 0.0 ? uHz * (1.0 - pow(clamp(-r.y, 0.0, 1.0), 0.65)) * 0.97 : uHz + (uWl - uHz) * clamp(r.y, 0.0, 1.0);
  return texture2D(uEnv, vec2(u, v)).rgb;
}

void main() {
  vec2 p = (vP - uC) / uR;
  float rad = length(p);
  float ang = atan(p.y, p.x);
  // living shape: low-order oscillation modes plus a squash along the velocity
  float wob = 1.0 + 0.026 * sin(2.0 * ang + uT * 2.3 + uSeed * 6.2832) + 0.017 * sin(3.0 * ang - uT * 3.1 + uSeed * 12.0) + 0.009 * sin(5.0 * ang + uT * 4.4 + uSeed * 3.0);
  float sp = length(uVel);
  if (sp > 1.0) { float c = dot(p / max(rad, 1e-4), uVel / sp); wob *= 1.0 + clamp(sp / 1400.0, 0.0, 0.1) * (c * c - 0.5); }
  float d = rad / wob;
  float aa = 1.3 / uR;
  float popA = 1.0 - smoothstep(0.0, 0.16, uPop);
  float body = (1.0 - smoothstep(1.0 - aa, 1.0 + aa, d)) * popA;
  float ring = 0.0;
  if (uPop > 0.0) {
    float rr = 1.0 + uPop * 0.6;
    float dots = smoothstep(0.5, 0.85, vnoise(vec2(ang * 9.0 + uSeed * 40.0, uSeed * 7.0)));
    ring = exp(-pow((rad - rr) / (0.02 + uPop * 0.035), 2.0)) * (1.0 - uPop) * (0.25 + 1.6 * dots);
  }
  if (body < 0.002 && ring < 0.002) discard;

  vec2 q = p / wob;
  float q2 = min(dot(q, q), 1.0);
  float nz = sqrt(1.0 - q2);
  vec3 n = vec3(q, nz);
  vec3 L = normalize(vec3(-0.45, -0.62, 0.65));
  vec3 rgb;
  float alpha;
  if (uKind < 0.5) {
    // soap film: reflectance per wavelength from two-beam interference, scaled by Fresnel
    float F = 0.025 + 0.975 * pow(1.0 - nz, 5.0);
    vec2 sw = q * 1.7 + vec2(uSeed * 17.0, uSeed * 5.0);
    vec2 warp = vec2(fbm(sw * 1.3 + uT * 0.06), fbm(sw * 1.1 - uT * 0.05 + 3.1));
    float flow = fbm(sw + warp * 1.7 + vec2(0.0, uT * 0.035));
    float thick = mix(260.0, 820.0, clamp(0.5 + 0.55 * q.y, 0.0, 1.0)) + (flow - 0.5) * 520.0; // drains thin at the top
    float cosTt = sqrt(1.0 - q2 / 1.7689);
    vec3 delta = 12.566 * 1.33 * max(thick, 0.0) * cosTt / vec3(650.0, 532.0, 450.0);
    vec3 film = 1.0 - cos(delta);
    film = mix(vec3(dot(film, vec3(0.333))), film, 0.62); // pastel, not neon
    vec3 R = clamp((F * film * 0.95 + F * 0.22) * uBoost, 0.0, 0.9);
    vec3 front = env(vec3(2.0 * nz * q, 2.0 * nz * nz - 1.0));
    vec3 back = env(vec3(-2.0 * nz * q, 2.0 * nz * nz - 1.0));
    vec3 refl = front * 1.45 + back * 0.45 + 0.05;
    rgb = refl * R;
    alpha = min((R.r + R.g + R.b) / 3.0, 0.7);
    // soft window reflection, sharp sun glint and a faint secondary highlight
    vec2 wq = q - vec2(-0.4, -0.44);
    wq = vec2(wq.x * 0.79 + wq.y * 0.61, -wq.x * 0.61 + wq.y * 0.79);
    float win = smoothstep(0.26, 0.15, abs(wq.x)) * smoothstep(0.12, 0.06, abs(wq.y)) * 0.5 * nz;
    float glint = pow(max(dot(n, L), 0.0), 460.0) * 2.4;
    float sec = exp(-pow((sqrt(q2) - 0.82) / 0.07, 2.0)) * smoothstep(0.2, 0.8, dot(normalize(q + 1e-4), vec2(0.6, 0.8))) * 0.18;
    rgb += vec3(win + glint + sec);
    // thin darker outline so bubbles read against bright pages too
    float outline = exp(-pow((d - 0.982) / 0.014, 2.0));
    alpha = clamp(alpha + win * 0.4 + outline * 0.22, 0.0, 1.0);
    rgb += vec3(0.02, 0.05, 0.1) * outline;
  } else {
    // air bubble under water: mirror-like rim from total internal reflection
    float tir = pow(smoothstep(0.5, 0.97, sqrt(q2)), 1.5);
    vec3 surf = texture2D(uEnv, vec2(0.5 + q.x * 0.3, uWl - 0.012)).rgb * 1.3;
    rgb = surf * tir + vec3(0.01, 0.035, 0.05);
    alpha = tir * 0.92 + 0.06;
    float lip = smoothstep(0.9, 0.985, sqrt(q2)) * (1.0 - smoothstep(0.985, 1.0, d)) * 0.4;
    float glint = pow(max(dot(n, L), 0.0), 220.0) * 1.8;
    rgb += vec3(lip + glint);
  }
  rgb += vec3(0.04, 0.12, 0.26) * uTint;
  alpha = clamp(alpha + 0.28 * uTint, 0.0, 1.0);
  gl_FragColor = vec4(rgb * body + vec3(ring), alpha * body);
}`;

/** Compiles the bubble shader, sets up the quad, blending and the reflection map on a WebGL context. */
export function initBubbleGL(gl: WebGLRenderingContext) {
  const shader = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("bubble shader: " + gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram()!;
  try {
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("bubble program: " + gl.getProgramInfoLog(prog));
  } catch (e) {
    console.warn(e);
    return null;
  }
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const aLoc = gl.getAttribLocation(prog, "a");
  gl.enableVertexAttribArray(aLoc);
  gl.vertexAttribPointer(aLoc, 2, gl.FLOAT, false, 0, 0);
  const U = (name: string) => gl.getUniformLocation(prog, name);
  const u = { C: U("uC"), R: U("uR"), Res: U("uRes"), T: U("uT"), Seed: U("uSeed"), Kind: U("uKind"), Pop: U("uPop"), Hz: U("uHz"), Wl: U("uWl"), Vel: U("uVel"), Env: U("uEnv"), Boost: U("uBoost"), Tint: U("uTint") };
  gl.uniform1f(u.Hz, HZ_V);
  gl.uniform1f(u.Wl, WL_V);
  gl.uniform1i(u.Env, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  let ready = false;
  const tex = gl.createTexture();
  const img = new Image();
  img.onload = () => {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    ready = true;
  };
  img.src = BUBBLE_ENV;
  return { u, ready: () => ready };
}

/** Live GLSL bubble logo on a small canvas. Returns a cleanup function, or null if WebGL isn't available. */
export function startLogo(canvas: HTMLCanvasElement, size: number, seed = 0.37): (() => void) | null {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
  if (!gl) return null;
  const g = initBubbleGL(gl);
  if (!g) return null;
  const { u } = g;
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.uniform2f(u.Res, size, size);
  gl.uniform2f(u.C, size / 2, size / 2);
  gl.uniform1f(u.R, size * 0.45);
  gl.uniform1f(u.Seed, seed);
  gl.uniform1f(u.Kind, 0);
  gl.uniform1f(u.Pop, 0);
  gl.uniform2f(u.Vel, 0, 0);
  gl.uniform1f(u.Boost, 2.2);
  gl.uniform1f(u.Tint, 1);
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let raf = 0;
  let alive = true;
  const frame = (now: number) => {
    if (!alive) return;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (g.ready()) {
      gl.uniform1f(u.T, calm ? 7 : now / 1000);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    if (!calm || !g.ready()) raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => {
    alive = false;
    cancelAnimationFrame(raf);
  };
}

let stopPage: (() => void) | null = null;
/** Removes the in-page bubble overlay (the launcher uses this when bubbles move out onto the desktop). */
export function stopBubbles(): void {
  stopPage?.();
  stopPage = null;
}

interface Bubble { x: number; y: number; r: number; tr: number; vx: number; vy: number; seed: number; kind: 0 | 1; pop: number; extra: boolean }

export function startBubbles(): void {
  if (typeof window === "undefined") return;
  const w = window as unknown as { __neptuneBubbles?: boolean };
  if (w.__neptuneBubbles) return;
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:35;pointer-events:none";
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
  if (!gl) return;
  w.__neptuneBubbles = true;

  const g = initBubbleGL(gl);
  if (!g) return;
  const u = g.u;
  gl.uniform1f(u.Boost, 1);
  gl.uniform1f(u.Tint, 0);

  // viewport + where the backdrop's waterline lands on screen (background-size: cover, centred)
  let vw = 0, vh = 0, wlY = 0;
  const resize = () => {
    vw = window.innerWidth;
    vh = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    const s = Math.max(vw / IMG_W, vh / IMG_H);
    wlY = (vh - IMG_H * s) / 2 + WL_V * IMG_H * s;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u.Res, vw, vh);
  };
  resize();
  // Every listener below is detached again when the bubbles are switched off.
  const ac = new AbortController();
  window.addEventListener("resize", resize, { signal: ac.signal });

  const rand = Math.random;
  const skyBubble = (fromEdge: boolean): Bubble => {
    const r = 12 + 60 * Math.pow(rand(), 2.4) + (rand() < 0.12 ? 38 : 0);
    const room = Math.max(40, wlY - 2 * r - 30);
    return { x: fromEdge ? -r - rand() * 240 : rand() * vw, y: r + 14 + rand() * room, r, tr: r, vx: 10 + rand() * 12, vy: 0, seed: rand(), kind: 0, pop: 0, extra: false };
  };
  const waterBubble = (fromBottom: boolean): Bubble => {
    const r = 3 + 10 * Math.pow(rand(), 2);
    return { x: rand() * vw, y: fromBottom ? vh + r + rand() * 200 : wlY + 30 + rand() * Math.max(10, vh - wlY), r, tr: r, vx: 0, vy: -(30 + r * 6), seed: rand(), kind: 1, pop: 0, extra: false };
  };
  const bubbles: Bubble[] = [];
  const skyCount = Math.max(6, Math.min(18, Math.round((vw * vh) / 120000)));
  const waterCount = Math.max(6, Math.min(22, Math.round((vw * Math.max(0, vh - wlY)) / 45000)));
  for (let i = 0; i < skyCount; i++) bubbles.push(skyBubble(false));
  for (let i = 0; i < waterCount; i++) bubbles.push(waterBubble(false));

  const pointer = { x: -1e5, y: -1e5, vx: 0, vy: 0, t: 0, on: false };
  window.addEventListener("pointermove", (e) => {
    const now = performance.now(), dt = Math.max(8, now - pointer.t) / 1000;
    if (pointer.on) { pointer.vx = pointer.vx * 0.5 + ((e.clientX - pointer.x) / dt) * 0.5; pointer.vy = pointer.vy * 0.5 + ((e.clientY - pointer.y) / dt) * 0.5; }
    pointer.x = e.clientX; pointer.y = e.clientY; pointer.t = now; pointer.on = true;
  }, { passive: true, signal: ac.signal });
  document.addEventListener("pointerleave", () => { pointer.on = false; }, { signal: ac.signal });
  window.addEventListener("blur", () => { pointer.on = false; }, { signal: ac.signal });

  const pop = (b: Bubble) => {
    b.pop = 0.0001;
    for (const o of bubbles) {
      if (o === b || o.pop > 0) continue;
      const dx = o.x - b.x, dy = o.y - b.y, dist = Math.hypot(dx, dy) || 1, reach = b.r * 3 + o.r;
      if (dist < reach) { const f = (1 - dist / reach) * 260; o.vx += (dx / dist) * f; o.vy += (dy / dist) * f; }
    }
  };
  window.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const el = e.target instanceof Element ? e.target : null;
    if (el && el.closest(INTERACTIVE)) return;
    let hit: Bubble | null = null;
    for (const b of bubbles) if (b.pop === 0 && Math.hypot(b.x - e.clientX, b.y - e.clientY) < b.r * 1.05 && (!hit || b.r < hit.r)) hit = b;
    if (hit) { pop(hit); return; }
    if (el && el.closest(CHROME)) return;
    if (e.clientY < wlY) {
      if (bubbles.filter((b) => b.extra && b.pop === 0).length >= 12) return;
      const tr = 24 + rand() * 46;
      bubbles.push({ x: e.clientX, y: e.clientY, r: 3, tr, vx: (rand() - 0.5) * 30, vy: -20 - rand() * 20, seed: rand(), kind: 0, pop: 0, extra: true });
    } else {
      for (let i = 0; i < 7; i++) { const r = 2.5 + rand() * 7; bubbles.push({ x: e.clientX + (rand() - 0.5) * 30, y: e.clientY + (rand() - 0.5) * 20, r, tr: r, vx: (rand() - 0.5) * 80, vy: -40 - rand() * 80, seed: rand(), kind: 1, pop: 0, extra: true }); }
    }
  }, { passive: true, signal: ac.signal });

  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const step = (dt: number, t: number) => {
    pointer.vx *= Math.exp(-dt * 5);
    pointer.vy *= Math.exp(-dt * 5);
    for (const b of bubbles) {
      if (b.pop > 0) { b.pop += dt / 0.32; continue; }
      b.r += (b.tr - b.r) * Math.min(1, dt * 5);
      if (!calm) {
        if (b.kind === 0) {
          b.vx += (14 - b.vx) * dt * 0.3 + Math.sin(t * 0.7 + b.seed * 20) * 7 * dt;
          b.vy += Math.sin(t * 0.9 + b.seed * 31) * 8 * dt - b.vy * dt * 0.5;
          const top = b.r + 8, bottom = wlY - b.r * 0.6;
          if (b.y < top) b.vy += (top - b.y) * 4 * dt;
          if (b.y > bottom) b.vy -= (b.y - bottom) * 4 * dt;
        } else {
          b.vy += (-(28 + b.tr * 6) - b.vy) * dt * 1.5;
          b.vx += (Math.sin(t * 3 + b.seed * 50) * 18 - b.vx) * dt * 2;
        }
      }
      if (pointer.on) {
        const dx = b.x - pointer.x, dy = b.y - pointer.y, dist = Math.hypot(dx, dy) || 1, infl = b.r + 120;
        if (dist < infl) {
          const f = (1 - dist / infl) ** 2;
          b.vx += ((dx / dist) * 1500 + pointer.vx * 2.4) * f * dt;
          b.vy += ((dy / dist) * 1500 + pointer.vy * 2.4) * f * dt;
        }
      }
      const damp = Math.exp(-dt * (b.kind === 0 ? 0.9 : 1.8));
      b.vx *= damp;
      b.vy *= damp;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.kind === 0) {
        if (b.x - b.r > vw + 40) { if (b.extra) b.pop = 1; else Object.assign(b, skyBubble(true)); }
        else if (b.x + b.r < -300) b.x = vw + b.r;
      } else if (b.y - b.r < wlY) b.pop = 0.0001; // bursts at the surface
    }
    // soft collisions between sky bubbles
    for (let i = 0; i < bubbles.length; i++) {
      const a = bubbles[i];
      if (a.kind || a.pop) continue;
      for (let j = i + 1; j < bubbles.length; j++) {
        const b = bubbles[j];
        if (b.kind || b.pop) continue;
        const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy) || 1, min = a.r + b.r;
        if (dist < min) {
          const push = (min - dist) * 0.5, nx = dx / dist, ny = dy / dist, ka = b.r / min, kb = a.r / min;
          a.x -= nx * push * ka; a.y -= ny * push * ka; b.x += nx * push * kb; b.y += ny * push * kb;
          const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (rel < 0) { a.vx += nx * rel * ka; a.vy += ny * rel * ka; b.vx -= nx * rel * kb; b.vy -= ny * rel * kb; }
        }
      }
    }
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      if (b.pop < 1) continue;
      if (b.extra) bubbles.splice(i, 1);
      else bubbles[i] = b.kind === 0 ? skyBubble(true) : waterBubble(true);
    }
  };

  const draw = (t: number) => {
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!g.ready()) return;
    gl.uniform1f(u.T, t);
    for (const b of bubbles) {
      const reach = b.r * 1.7;
      if (b.x + reach < 0 || b.x - reach > vw || b.y + reach < 0 || b.y - reach > vh) continue;
      gl.uniform2f(u.C, b.x, b.y);
      gl.uniform1f(u.R, Math.max(b.r, 1));
      gl.uniform1f(u.Seed, b.seed);
      gl.uniform1f(u.Kind, b.kind);
      gl.uniform1f(u.Pop, Math.min(b.pop, 1));
      gl.uniform2f(u.Vel, b.vx, b.vy);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  };

  let last = performance.now();
  let alive = true;
  stopPage = () => {
    alive = false;
    ac.abort();
    canvas.remove();
    // Free the GPU memory now; switching the bubbles back on makes a fresh canvas.
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    w.__neptuneBubbles = false;
  };
  const frame = (now: number) => {
    if (!alive) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    step(dt, now / 1000);
    draw(now / 1000);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  document.body.appendChild(canvas);
  if (import.meta.env.DEV) (window as unknown as { __bubbles?: unknown }).__bubbles = { bubbles, pop, step, wl: () => wlY };
}
