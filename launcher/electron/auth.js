// Microsoft → Xbox Live → Minecraft sign-in, and the ownership check.
// https://minecraft.wiki/w/Microsoft_authentication describes each step.

import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { fetchJson } from "./net.js";

const AUTHORIZE = "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize";
const TOKEN = "https://login.microsoftonline.com/consumers/oauth2/v2.0/token";
const SCOPE = "XboxLive.signin offline_access";

export class AuthError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const b64url = (buf) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const PAGE = (title, text) => `<!doctype html><meta charset="utf-8"><title>${title}</title>
<body style="font-family:system-ui,sans-serif;background:#100d16;color:#ece8f3;display:grid;place-items:center;height:100vh;margin:0">
<div style="text-align:center"><h1 style="font-weight:600">${title}</h1><p style="color:#a69db7">${text}</p></div>`;

/**
 * Opens Microsoft's sign-in page in the user's browser and waits for it to redirect back
 * to a one-off local address. Uses PKCE, so no client secret is needed.
 */
export function microsoftLogin({ clientId, openUrl, timeoutMs = 5 * 60_000 }) {
  if (!clientId) throw new AuthError("no-client-id", "Microsoft sign-in isn't set up in this build yet (see SETUP-MICROSOFT.md).");
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const state = b64url(randomBytes(16));

  return new Promise((resolve, reject) => {
    let redirectUri = "";
    const finish = (err, value) => {
      clearTimeout(timer);
      server.close();
      err ? reject(err) : resolve(value);
    };
    const server = createServer(async (req, res) => {
      const url = new URL(req.url, "http://localhost");
      if (url.pathname !== "/") return res.writeHead(404).end();
      const code = url.searchParams.get("code");
      const error = url.searchParams.get("error_description") || url.searchParams.get("error");
      if (url.searchParams.get("state") !== state || (!code && !error)) {
        return res.writeHead(400, { "Content-Type": "text/html" }).end(PAGE("Sign-in failed", "Something didn't match. Try again from the launcher."));
      }
      if (error) {
        res.writeHead(200, { "Content-Type": "text/html" }).end(PAGE("Sign-in cancelled", "You can close this tab and go back to Neptune."));
        return finish(new AuthError("cancelled", "Microsoft sign-in was cancelled."));
      }
      res.writeHead(200, { "Content-Type": "text/html" }).end(PAGE("Signed in", "You can close this tab and go back to Neptune."));
      try {
        const tokens = await fetchJson(TOKEN, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ client_id: clientId, grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier, scope: SCOPE }),
        });
        finish(null, tokens);
      } catch (e) {
        finish(new AuthError("token", `Microsoft didn't accept the sign-in (${e.body?.error_description ?? e.message}).`));
      }
    });
    const timer = setTimeout(() => finish(new AuthError("timeout", "Sign-in timed out. Try again.")), timeoutMs);
    // Port 0 picks a free port; Azure allows any port on http://localhost for desktop apps.
    server.listen(0, "127.0.0.1", () => {
      redirectUri = `http://localhost:${server.address().port}`;
      const params = new URLSearchParams({
        client_id: clientId,
        response_type: "code",
        redirect_uri: redirectUri,
        scope: SCOPE,
        code_challenge: challenge,
        code_challenge_method: "S256",
        state,
        prompt: "select_account",
      });
      openUrl(`${AUTHORIZE}?${params}`);
    });
  });
}

export async function refreshMicrosoft(clientId, refreshToken) {
  try {
    return await fetchJson(TOKEN, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, grant_type: "refresh_token", refresh_token: refreshToken, scope: SCOPE }),
    });
  } catch {
    throw new AuthError("expired", "Your Microsoft sign-in expired. Sign in again.");
  }
}

const XSTS_ERRORS = {
  2148916227: "This Xbox account is banned.",
  2148916233: "This Microsoft account doesn't have an Xbox profile yet. Sign in once at minecraft.net to create one, then try again.",
  2148916235: "Xbox Live isn't available in your country or region.",
  2148916236: "This account needs adult verification on xbox.com before it can play.",
  2148916237: "This account needs adult verification on xbox.com before it can play.",
  2148916238: "This is a child account. An adult needs to add it to a Microsoft family group before it can sign in.",
};

/** Turns a Microsoft access token into a Minecraft session, checking the game is owned. */
export async function minecraftFromMicrosoft(msAccessToken) {
  const json = { "Content-Type": "application/json", Accept: "application/json" };

  const xbl = await fetchJson("https://user.auth.xboxlive.com/user/authenticate", {
    method: "POST",
    headers: json,
    body: JSON.stringify({
      Properties: { AuthMethod: "RPS", SiteName: "user.auth.xboxlive.com", RpsTicket: `d=${msAccessToken}` },
      RelyingParty: "http://auth.xboxlive.com",
      TokenType: "JWT",
    }),
  }).catch(() => {
    throw new AuthError("xbox", "Xbox Live sign-in failed. Try again in a minute.");
  });

  let xsts;
  try {
    xsts = await fetchJson("https://xsts.auth.xboxlive.com/xsts/authorize", {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        Properties: { SandboxId: "RETAIL", UserTokens: [xbl.Token] },
        RelyingParty: "rp://api.minecraftservices.com/",
        TokenType: "JWT",
      }),
    });
  } catch (e) {
    throw new AuthError("xsts", XSTS_ERRORS[e.body?.XErr] ?? "Xbox Live wouldn't authorize this account.");
  }
  const uhs = xsts.DisplayClaims.xui[0].uhs;
  const xuid = xsts.DisplayClaims.xui[0].xid ?? "";

  let mc;
  try {
    mc = await fetchJson("https://api.minecraftservices.com/authentication/login_with_xbox", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ identityToken: `XBL3.0 x=${uhs};${xsts.Token}` }),
    });
  } catch (e) {
    if (e.status === 403) {
      throw new AuthError(
        "not-approved",
        "Minecraft refused this launcher's sign-in. New launchers need Mojang's approval first (see SETUP-MICROSOFT.md, step 3).",
      );
    }
    throw new AuthError("minecraft", "Minecraft's sign-in service didn't respond. Try again in a minute.");
  }

  const auth = { Authorization: `Bearer ${mc.access_token}` };
  let profile;
  try {
    profile = await fetchJson("https://api.minecraftservices.com/minecraft/profile", { headers: auth });
  } catch (e) {
    if (e.status === 404) {
      throw new AuthError("not-owned", "This Microsoft account doesn't own Minecraft: Java Edition. Buy it or check you picked the right account.");
    }
    throw new AuthError("profile", "Couldn't load your Minecraft profile. Try again in a minute.");
  }

  const skin = profile.skins?.find((s) => s.state === "ACTIVE") ?? profile.skins?.[0];
  return {
    uuid: profile.id,
    name: profile.name,
    skinUrl: skin?.url ?? null,
    skinVariant: skin?.variant ?? "CLASSIC",
    xuid,
    accessToken: mc.access_token,
    expiresAt: Date.now() + (mc.expires_in ?? 86_400) * 1000 - 60_000,
  };
}
