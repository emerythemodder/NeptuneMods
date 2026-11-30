// Launcher settings that are fixed at build time.

/**
 * Azure app (client) ID for Microsoft sign-in. It isn't a secret: desktop apps can't keep
 * one, so it's safe to commit. See SETUP-MICROSOFT.md for how to create it, and note that
 * Mojang has to approve the app before Minecraft sign-in works.
 */
export const MS_CLIENT_ID = process.env.NEPTUNE_MS_CLIENT_ID || "df422b7b-571e-443a-9be7-3a72be67ae34";

export const LAUNCHER_NAME = "neptune-launcher";

/** Where the launcher reads Neptune's published projects. */
export const NEPTUNE_SITE = "https://neptunemc.com";
