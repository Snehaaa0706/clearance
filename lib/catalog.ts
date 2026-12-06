import catalog from "@/data/catalog.json";
import { library } from "./library";

export const directory = catalog;

export function slugify(name: string) {
  return (
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "app"
  );
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const managed = new Set(catalog.managedNames.map(key));

/** true: Composio runs an app for it. false: it does not. null: close enough to a listed name that we will not guess. */
export function composioStatus(name: string): boolean | null {
  const k = key(name);
  if (managed.has(k)) return true;
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const near = catalog.managedNames.some((m) => {
    const mw = m.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    return mw.every((w) => words.includes(w)) || words.every((w) => mw.includes(w));
  });
  return near ? null : false;
}

/** "https://www.calendly.com/pricing" and "Calendly" both mean Calendly. */
export function bareName(query: string) {
  if (!/^\S+\.\S+$/.test(query.trim())) return query;
  return query
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^(www|developers?|docs|api)\./i, "")
    .replace(/[/?#].*$/, "")
    .replace(/(\.(co|com))?\.[a-z]{2,}$/i, "");
}

/** Sends people straight to a guide we already have, whether they typed a name or a URL. */
export function findInLibrary(query: string) {
  const k = key(bareName(query));
  return library.find((g) => key(g.name) === k || key(g.slug) === k);
}

export const queue = catalog.queue.filter((a) => !library.some((g) => key(g.name) === key(a.name)));
