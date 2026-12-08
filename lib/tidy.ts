/**
 * Small repairs to a draft before it is checked against the schema. Asking a model to send a
 * whole guide again takes a minute, and most misses are this kind of thing. Nothing here adds
 * or changes a claim.
 */

import { STAGES } from "./schema";

const ORDER: string[] = [...STAGES];
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const isUrl = (v: unknown) => typeof v === "string" && /^https?:\/\//.test(v) && URL.canParse(v);

function dropEmpty(o: Obj, ...keys: string[]) {
  for (const k of keys) if (typeof o[k] === "string" && !(o[k] as string).trim()) delete o[k];
}
function wantList(o: Obj, ...keys: string[]) {
  for (const k of keys) if (o[k] === undefined) o[k] = [];
}

/** The first words of a long anchor are still an exact quote. */
function shorten(anchor: string, max = 110) {
  if (anchor.length <= max) return anchor;
  const cut = anchor.slice(0, max + 1);
  return cut.slice(0, cut.lastIndexOf(" ")).trim() || anchor.slice(0, max);
}

/** Some sites hide addresses from programs. We leave it hidden and say where a person can see it. */
function showWhere(v: unknown, key = ""): unknown {
  if (typeof v === "string") return key === "anchor" ? v : v.replace(/\[email\s?protected\]/gi, "the address on the provider's support page");
  if (Array.isArray(v)) return v.map((x) => showWhere(x, key));
  return isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, showWhere(x, k)])) : v;
}

export function tidyWritten(raw: unknown): unknown {
  const v = showWhere(raw);
  if (!isObj(v)) return v;
  // Some models send the guide itself, without the wrapper.
  const out: Obj = !v.guide && !v.noGuide && v.paths && v.facts ? { guide: v } : v;
  const g = out.guide;
  if (!isObj(g)) return out;
  if (isObj(out.noGuide) && !out.noGuide.reason) delete out.noGuide;

  // "Dropbox API" is Dropbox. The name decides the link and whether we find it in Composio's directory.
  if (typeof g.name === "string") g.name = g.name.replace(/\s+(REST )?API$/i, "");
  dropEmpty(g, "trap", "portal");
  if (g.portal && !isUrl(g.portal)) delete g.portal;
  wantList(g, "trapFacts", "stuck", "unknowns", "kit", "officialDomains");
  if (isObj(g.skip) && !g.skip.text) delete g.skip;
  if (isObj(g.skip)) wantList(g.skip, "facts");

  for (const n of list(g.needs)) {
    dropEmpty(n, "cost");
    if (!ORDER.includes(n.stage as string)) delete n.stage;
    wantList(n, "facts");
    if (Array.isArray(n.paths) && n.paths.length === 0) delete n.paths;
  }
  for (const f of list(g.facts)) {
    dropEmpty(f, "anchor");
    if (typeof f.anchor === "string") f.anchor = shorten(f.anchor);
  }
  for (const p of list(g.paths)) {
    wantList(p, "scopes");
    if (Array.isArray(p.stages)) p.stages.sort((a, b) => ORDER.indexOf(a?.key) - ORDER.indexOf(b?.key));
    for (const s of list(p.stages)) {
      dropEmpty(s, "limit", "waitText");
      wantList(s, "facts");
      if (s.waitDays === undefined) s.waitDays = null;
    }
  }
  for (const s of list(g.steps)) {
    dropEmpty(s, "url", "why");
    if (s.url && !isUrl(s.url)) delete s.url;
    if (Array.isArray(s.paths) && s.paths.length === 0) delete s.paths;
    wantList(s, "facts");
  }
  for (const s of list(g.stuck)) wantList(s, "facts");
  return out;
}
