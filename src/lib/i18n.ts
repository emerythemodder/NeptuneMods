// Tiny i18n layer. English source strings are the keys; translations live in ./ru.
// The language is fixed for the lifetime of the page: changing it saves the choice and reloads.
import { RU, RU_PLURAL } from "./ru.ts";

export type Lang = "en" | "ru";
export type LangPref = "auto" | Lang;
const KEY = "neptune:lang";

export function langPref(): LangPref {
  try {
    const v = localStorage.getItem(KEY);
    return v === "en" || v === "ru" ? v : "auto";
  } catch {
    return "auto";
  }
}

function detect(): Lang {
  const p = langPref();
  if (p !== "auto") return p;
  if (typeof navigator === "undefined") return "en";
  const first = (navigator.languages && navigator.languages[0]) || navigator.language || "en";
  return first.toLowerCase().startsWith("ru") ? "ru" : "en";
}

export const lang: Lang = detect();
export const locale = lang === "ru" ? "ru-RU" : "en-US";
if (typeof document !== "undefined") document.documentElement.lang = lang;

/** Save the language choice and reload so every string re-renders in it. */
export function setLang(p: LangPref): void {
  try {
    if (p === "auto") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, p);
  } catch {
    /* storage blocked: the choice just won't persist */
  }
  location.reload();
}

export const LANGS: { value: LangPref; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "en", label: "English" },
  { value: "ru", label: "Русский" },
];

type Vars = Record<string, unknown>;
const fill = (s: string, v?: Vars) => (v ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? String(v[k]) : m)) : s);

/** Translate an English UI string; `{name}` placeholders are filled from `vars`. */
export function tr(s: string, vars?: Vars): string {
  return fill(lang === "ru" ? (RU[s] ?? s) : s, vars);
}

const enRules = new Intl.PluralRules("en-US");
const ruRules = new Intl.PluralRules("ru-RU");
const num = new Intl.NumberFormat(locale);

/** Plural-aware translation, e.g. `trn(n, "{n} mod", "{n} mods")`. Russian one/few/many forms are keyed by the English plural. */
export function trn(n: number, one: string, other: string, vars?: Vars): string {
  const v: Vars = { n: num.format(n), ...vars };
  if (lang === "ru") {
    const f = RU_PLURAL[other];
    if (f) {
      const c = ruRules.select(n);
      return fill(c === "one" ? f[0] : c === "few" ? f[1] : f[2], v);
    }
  }
  return fill(enRules.select(n) === "one" ? one : other, v);
}
