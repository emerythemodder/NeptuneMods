import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { AuthError, minecraftFromMicrosoft, microsoftLogin, refreshMicrosoft } from "./auth.js";
import { MS_CLIENT_ID } from "./config.js";
import { paths } from "./paths.js";

// Accounts are kept in accounts.json. Tokens are encrypted with the OS keychain
// (Electron's safeStorage, passed in as `crypto`) so other programs can't read them.

let crypto = { encrypt: (s) => s, decrypt: (s) => s };
export function useCrypto(c) {
  crypto = c;
}

// Offline players exist only for the developer's own testing. main.js turns this on only
// when running from source with --dev-offline; packaged builds can never enable it.
let devOffline = false;
export function setDevOffline(on) {
  devOffline = Boolean(on);
}

/** The UUID vanilla Minecraft gives an offline player: Java's UUID.nameUUIDFromBytes("OfflinePlayer:<name>"). */
export function offlineUuid(name) {
  const b = createHash("md5").update(`OfflinePlayer:${name}`, "utf8").digest();
  b[6] = (b[6] & 0x0f) | 0x30;
  b[8] = (b[8] & 0x3f) | 0x80;
  return b.toString("hex");
}

async function load() {
  try {
    return JSON.parse(await readFile(paths.accounts(), "utf8"));
  } catch {
    return { active: null, list: [] };
  }
}

const save = (data) => writeFile(paths.accounts(), JSON.stringify(data, null, 2));

/** What the UI sees: no tokens. */
const publicView = (a) => ({ uuid: a.uuid, name: a.name, skinUrl: a.skinUrl ?? null, skinVariant: a.skinVariant ?? "CLASSIC", offline: Boolean(a.offline) });

export async function listAccounts() {
  const data = await load();
  return { active: data.active, list: data.list.map(publicView), configured: Boolean(MS_CLIENT_ID), devOffline };
}

function toStored(mc, msRefresh) {
  return {
    uuid: mc.uuid,
    name: mc.name,
    skinUrl: mc.skinUrl,
    skinVariant: mc.skinVariant,
    xuid: mc.xuid,
    msRefresh: crypto.encrypt(msRefresh),
    mcToken: crypto.encrypt(mc.accessToken),
    expiresAt: mc.expiresAt,
  };
}

export async function addAccount(openUrl) {
  const ms = await microsoftLogin({ clientId: MS_CLIENT_ID, openUrl });
  const mc = await minecraftFromMicrosoft(ms.access_token);
  const data = await load();
  data.list = [...data.list.filter((a) => a.uuid !== mc.uuid), toStored(mc, ms.refresh_token)];
  data.active = mc.uuid;
  await save(data);
  return publicView(mc);
}

export async function addOfflineAccount(name) {
  if (!devOffline) throw new Error("Offline players are only available in the dev build.");
  const clean = String(name ?? "").trim();
  if (!/^\w{3,16}$/.test(clean)) throw new Error("Use 3–16 letters, numbers or underscores, like a real Minecraft name.");
  const acct = { uuid: offlineUuid(clean), name: clean, offline: true };
  const data = await load();
  data.list = [...data.list.filter((a) => a.uuid !== acct.uuid), acct];
  data.active = acct.uuid;
  await save(data);
  return publicView(acct);
}

export async function removeAccount(uuid) {
  const data = await load();
  data.list = data.list.filter((a) => a.uuid !== uuid);
  if (data.active === uuid) data.active = data.list[0]?.uuid ?? null;
  await save(data);
}

export async function setActive(uuid) {
  const data = await load();
  if (!data.list.some((a) => a.uuid === uuid)) throw new Error("Unknown account");
  data.active = uuid;
  await save(data);
}

/**
 * A ready-to-use game session for the active account, refreshing tokens if needed.
 * Ownership is re-checked on every refresh.
 */
export async function activeSession() {
  const data = await load();
  const acct = data.list.find((a) => a.uuid === data.active);
  if (!acct) throw new AuthError("no-account", "Sign in with Microsoft to play.");
  if (acct.offline) {
    if (!devOffline) throw new AuthError("no-account", "Offline players only work in the dev build. Sign in with Microsoft to play.");
    return { uuid: acct.uuid, name: acct.name, xuid: "", accessToken: "0", userType: "legacy" };
  }
  if (Date.now() < acct.expiresAt) {
    return { uuid: acct.uuid, name: acct.name, xuid: acct.xuid, accessToken: crypto.decrypt(acct.mcToken) };
  }
  const ms = await refreshMicrosoft(MS_CLIENT_ID, crypto.decrypt(acct.msRefresh));
  const mc = await minecraftFromMicrosoft(ms.access_token);
  Object.assign(acct, toStored(mc, ms.refresh_token ?? crypto.decrypt(acct.msRefresh)));
  await save(data);
  return { uuid: mc.uuid, name: mc.name, xuid: mc.xuid, accessToken: mc.accessToken };
}

