import { locale } from "./i18n";

const compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat(locale);
const dateFmt = new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric" });
const rel = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });

export const formatCompact = (n: number) => compact.format(n);
export const formatNumber = (n: number) => full.format(n);
export const formatDate = (s: string) => (s ? dateFmt.format(new Date(s)) : "");

/** "today", "yesterday", "5 days ago", "2 months ago" … in the page language. */
export function timeAgo(s: string): string {
  if (!s) return "";
  const days = Math.max(0, Math.floor((Date.now() - new Date(s).getTime()) / 86_400_000));
  if (days < 30) return rel.format(-days, "day");
  const months = Math.floor(days / 30);
  if (months < 12) return rel.format(-months, "month");
  return rel.format(-Math.floor(days / 365), "year");
}
