import type { Guide } from "./schema";
import { claimsOfSize, hostMatches, knowsAboutReview, NO_REVIEW, normalise, sameUrl, sizes, type Page } from "./verify";

/**
 * Notes on a first draft, written by code. Each one is something a careful editor would send
 * back, and something a program can see without understanding the provider.
 */

const HOW_LONG = /\b(minutes?|hours?|days?|weeks?|months?|today|same day|straight away|sitting|wait(ing)?|self-serve|no (published|stated)|does not say|never)\b/i;
const A_CEILING = /\d|\b(one|two|three|five|ten|only|own|single|named)\b/i;
const AN_API_CALL = /^\s*(GET|POST|PUT|curl)\b|grant_type=|client_id=|client_secret[=:]/im;
const COMPOSIO_DOES_IT = /\b(build|implement|code|write|handle)\b.{0,30}\b(oauth (2\.0 )?(flow|on|and)|authori[sz]ation (code )?flow|token (refresh|exchange|storage)|refresh tokens?)\b|\b(store|save)\b.{0,20}\b(credentials|client secret|tokens)\b/i;
const ABOUT_RULES = /approv|review|verif|certif|publish|submit|distribut|limit|quota|polic|requirement/i;

const WHO = /\b(any|anyone|all|every|other|external|outside|only|specific|up to \d+)\b/i;
const THEM = /\b(anyone|users?|accounts?|workspaces?|organi[sz]ations?|teams?|customers?|compan(y|ies)|stores?|testers?|merchants?)\b/i;
const GET_IN = /\b(authori[sz]e|install|connect|distribut\w*|grant access)\b/i;
const BEFORE = /\b(without|before|until|unless|unlisted|unpublished|unverified|private|draft|link|url)\b/i;

/**
 * Lines that may say who can connect before a review. It is the question that matters most, the
 * answer is often one sentence on a long page, and a model that misses it gets everything else wrong.
 */
export function doors(pages: Page[], max = 6) {
  const lines = pages.flatMap((p) =>
    (p.text.match(/[^.!?\n]+[.!?]?/g) ?? [])
      .map((t) => t.trim())
      .filter((t) => t.length > 30 && t.length < 320 && WHO.test(t) && THEM.test(t) && GET_IN.test(t))
      .map((line) => ({ url: p.url, line, score: Number(BEFORE.test(line)) + 2 * Number(/\b(any|anyone)\b/i.test(line)) + Number(/\b(review|approv|verif|publish|limit)/i.test(line)) })),
  );
  return lines
    .filter((l, i) => lines.findIndex((o) => o.line === l.line) === i)
    .sort((a, b) => b.score - a.score)
    .slice(0, max);
}

type Checked = Pick<Guide, "headline" | "facts" | "paths" | "steps" | "kit" | "needs">;

export function notesOn(g: Checked, pages: Page[], ownDomains: string[]): string[] {
  const notes: string[] = [];

  for (const f of g.facts.filter((f) => f.status === "unconfirmed")) {
    notes.push(`${f.id} could not be confirmed. ${f.note ?? ""} Copy the exact words from the page, or drop it: "${f.claim}"`);
  }
  const copied = g.facts.filter((f) => f.anchor && normalise(f.claim).startsWith(normalise(f.anchor)));
  if (copied.length > 2) notes.push(`${copied.map((f) => f.id).join(", ")} repeat the page. Say what the rule means for the developer, in your own words.`);
  if (g.paths.some((p) => p.stages.every((s) => !s.facts.length))) notes.push("A path points at no facts. Put the ids of the facts each stage rests on in its facts list.");
  if (!HOW_LONG.test(g.headline)) notes.push("The headline does not say how long it takes.");

  const claimsNone = [g.headline, ...g.steps.map((s) => s.how), ...g.paths.flatMap((p) => p.stages.map((s) => s.summary))].find((t) => NO_REVIEW.test(t));
  if (claimsNone && !knowsAboutReview(g.facts)) {
    notes.push(`No quoted line says there is no review: "${claimsNone}" If a page says so, quote it. If the pages are silent, write that the docs mention no review.`);
  }

  const waits = g.paths.some((p) => p.stages.some((s) => s.reach !== "open" || s.waitBasis !== "none"));
  if (waits && !g.steps.some((s) => s.owner === "provider")) {
    notes.push("A stage depends on the provider, but no step belongs to the provider.");
  }
  const open = (s: { waitBasis: string; reach: string }) => s.waitBasis === "none" && s.reach === "open";
  if (g.paths.some((p) => !p.stages.slice(1).every(open))) {
    for (const d of doors(pages).filter((d) => /\b(any|anyone)\b/i.test(d.line)).slice(0, 3)) notes.push(`The guide makes customers wait. ${d.url} says: "${d.line}" If that lets them connect without a review, change the stage and the headline.`);
  }
  for (const p of g.paths) {
    const [, pilot, everyone] = p.stages;
    if (pilot.waitBasis === "none" && pilot.reach === "open" && !pilot.limit && everyone.waitBasis !== "none" && /director|marketplace|listing|listed|gallery|app store/i.test(everyone.summary)) {
      notes.push(`"${p.goal}" makes any customer wait for a listing. Does a page say unlisted apps are capped or not allowed? If not, anyone with the link can connect, so "everyone" has no wait and the listing is optional.`);
    }
  }
  const vague = new Set(g.paths.flatMap((p) => p.stages.map((s) => s.limit)).filter((l): l is string => !!l && !A_CEILING.test(l)));
  for (const l of vague) notes.push(`"${l}" is not a limit. Say what runs out, or leave it out.`);

  for (const k of g.kit.filter((k) => AN_API_CALL.test(k.body))) notes.push(`"${k.label}" is an API call. The kit is for text people paste.`);
  if (!g.kit.length) notes.push("The kit is empty.");
  if (!g.steps.some((s) => s.owner === "agent")) notes.push("No step is for an agent. Choosing the narrowest scopes, drafting the form answers and checking the privacy policy against the provider's rules are work an agent can do.");
  for (const s of g.steps.filter((s) => COMPOSIO_DOES_IT.test(s.title))) notes.push(`"${s.title}" is work Composio does. Replace it with something the developer or an agent still has to do.`);
  if (!g.steps.some((s) => /redirect|callback/i.test(s.title + s.how))) notes.push("No step says where to add the redirect URL.");
  if ((g.needs?.length ?? 0) < 2) notes.push("needs is thin. What else do the pages ask for before step 1 or at review?");
  for (const c of claimsOfSize(g.headline).filter((c) => !sizes(g).has(c.n))) notes.push(`The headline says "${c.text}". Nothing in the guide gives that number.`);
  if (g.steps.length < 5) notes.push(`There are only ${g.steps.length} steps.`);

  // We opened a page about the rules, and nothing in the guide rests on it.
  const unused = pages
    .filter((p) => hostMatches(p.url, ownDomains) && ABOUT_RULES.test(new URL(p.url).pathname))
    .filter((p) => !g.facts.some((f) => sameUrl(f.url, p.url)));
  for (const p of unused.slice(0, 3)) notes.push(`Nothing is taken from ${p.url}, which looks like it has rules in it.`);

  return notes;
}

/** Whether one version of a guide stands on less than another. */
export function isWeaker(a: Guide, b: Guide) {
  const lost = (g: Guide) => g.facts.filter((f) => f.status === "unconfirmed").length;
  return a.run?.weak !== b.run?.weak ? !!a.run?.weak : lost(a) > lost(b);
}
