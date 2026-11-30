import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const UA = "NeptuneLauncher/0.1 (+https://neptunemc.com)";

export async function fetchJson(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { "User-Agent": UA, Accept: "application/json", ...init.headers } });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // Leave body null; callers get the status.
  }
  if (!res.ok) {
    const err = new Error(`${new URL(url).hostname} responded ${res.status}`);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body;
}

export function sha1File(path) {
  return new Promise((resolve, reject) => {
    const h = createHash("sha1");
    createReadStream(path)
      .on("data", (d) => h.update(d))
      .on("end", () => resolve(h.digest("hex")))
      .on("error", reject);
  });
}

/** True if the file exists and (when a hash is known) matches it. */
export async function isValid(path, sha1, size) {
  try {
    const s = await stat(path);
    if (size != null && s.size !== size) return false;
    if (!sha1) return s.size > 0;
    return (await sha1File(path)) === sha1.toLowerCase();
  } catch {
    return false;
  }
}

/**
 * Download a file, verifying its SHA-1 when given. Writes to a temporary name first so a
 * cancelled or corrupt download never leaves a broken file behind. Retries twice.
 */
export async function download(url, path, { sha1, size } = {}) {
  if (await isValid(path, sha1, size)) return false;
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.part`;
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA } });
      if (!res.ok) throw new Error(`${new URL(url).hostname} responded ${res.status} for ${url.split("/").pop()}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (sha1) {
        const got = createHash("sha1").update(buf).digest("hex");
        if (got !== sha1.toLowerCase()) throw new Error(`Checksum mismatch for ${url.split("/").pop()}`);
      }
      await writeFile(tmp, buf);
      await rename(tmp, path);
      return true;
    } catch (e) {
      lastErr = e;
      await rm(tmp, { force: true });
    }
  }
  throw lastErr;
}

/** Run tasks with a concurrency limit, reporting progress as each finishes. */
export async function pool(items, limit, worker, onProgress) {
  let next = 0;
  let done = 0;
  const run = async () => {
    while (next < items.length) {
      const i = next++;
      await worker(items[i], i);
      done++;
      onProgress?.(done, items.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
}
