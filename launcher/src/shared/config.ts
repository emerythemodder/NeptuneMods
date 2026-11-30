// Copied from the Neptune website (neptune-site/src), trimmed to what the launcher uses.

/** CurseForge API key; same default as the website. Override with VITE_CURSEFORGE_API_KEY. */
export const CURSEFORGE_API_KEY: string =
  import.meta.env.VITE_CURSEFORGE_API_KEY || "$2a$10$bL4bIL5pUWqfcO7KQtnMReakwtfHbNKh6v1uTpKlzhwoueEJQnPnm";

/** Neptune's own projects are read from the live site. */
export const NEPTUNE_SITE = "https://neptunemc.com";
