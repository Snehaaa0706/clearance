import { z } from "zod";
import { askJson, ModelError } from "./llm";
import { PICK, REVIEW, START, WRITE } from "./prompts";
import { likelyHosts, probeHosts, cleanHost } from "./probe";
import { excerpt, rankLinks, readPage, type Opened, type ReadResult } from "./read";
import { doors, notesOn } from "./review";
import { Draft, type Guide } from "./schema";
import { tidyWritten } from "./tidy";
import { hostMatches, isOwnDocs, sameUrl, settle, type ProbeResult } from "./verify";
import { composioStatus, slugify } from "./catalog";

/**
 * Research, write, check, and send it back once.
 *
 * 1. Research. A small model picks where to start and which links to follow. Our code opens
 *    the pages and tests the provider's OAuth servers, and keeps the raw text.
 * 2. Write. A better model sees only those pages and test results. If a page did not get
 *    opened, nothing on it can get into the guide.
 * 3. Check. lib/verify.ts looks for every fact's exact words in the text we kept.
 * 4. Send it back once. lib/review.ts writes notes on the draft, the model fixes it, and the
 *    check runs again. If the second version is worse supported, we keep the first.
 *
 * It starts from the provider's own site and follows its links. That needs no search
 * service, and it means most of the sources are the provider's.
 */

const RESEARCH_MS = 80_000;
const TOTAL_MS = 270_000;
/** A second draft is only worth starting if there is time to finish it. */
const REVIEW_NEEDS_MS = 60_000;
const REVIEW_MS = 85_000;
const MAX_ROUNDS = 4;
const MAX_PAGES = 20;
/** Reading is cheap. If the model stops early, we open the next best links up to this many. */
const ENOUGH_PAGES = 16;
const PAGE_CHARS = 16_000;
const ALL_CHARS = 190_000;

export type Progress =
  | { t: "start"; product: string; site: string }
  | { t: "read"; url: string; title?: string; words: number }
  | { t: "miss"; url: string; why: string }
  | { t: "probe"; tried: number; found: { url: string; registration: boolean }[] }
  | { t: "writing"; pages: number }
  | { t: "words"; words: number }
  | { t: "redo"; why: "shape" | "busy"; model: string }
  | { t: "checking" }
  | { t: "review"; notes: string[] }
  | { t: "again" }
  | { t: "ready"; slug: string }
  | { t: "checked"; confirmed: number; total: number; adjustments: string[] }
  | { t: "none"; reason: string; instead?: string }
  | { t: "done"; slug: string }
  | { t: "error"; message: string };

type Emit = (p: Progress) => void;
type Reader = (url: string, signal: AbortSignal) => Promise<ReadResult>;

export class NotApplicable extends Error {
  constructor(public reason: string, public instead?: string) {
    super(reason);
  }
}

const Start = z.object({
  found: z.boolean(),
  product: z.string(),
  website: z.string().describe("Main website, e.g. https://example.com"),
  startAt: z.array(z.string()).max(12).describe("Full web addresses"),
});

const Pick = z.object({
  open: z.array(z.string()).max(12).describe("Full web addresses, most useful first"),
  done: z.boolean(),
});

const Written = z
  .object({
    guide: Draft.optional(),
    noGuide: z
      .object({
        reason: z.string().describe("One or two sentences for the developer"),
        instead: z.string().optional().describe("What to do instead, if the pages say"),
      })
      .optional(),
  })
  .refine((w) => w.guide || w.noGuide, "Fill in guide, or noGuide if there is no guide to write");

/** Where developer docs usually live. Misses cost nothing and are not shown. */
function usualPlaces(domain: string) {
  const d = domain.replace(/^www\./, "");
  return [`https://developers.${d}/`, `https://developer.${d}/`, `https://docs.${d}/`, `https://docs.${d}/llms.txt`, `https://${d}/developers`, `https://${d}/`];
}

/** The part of a hostname you would buy: "developers.acme.co.uk" gives "acme.co.uk". */
export function ownDomain(host: string) {
  const parts = host.replace(/^www\./, "").split(".");
  const two = /^(co|com|org|net|gov|ac)$/.test(parts.at(-2) ?? "") && parts.length > 2;
  return parts.slice(two ? -3 : -2).join(".");
}

function describeProbes(rs: ProbeResult[]) {
  if (!rs.length) return "None of the hosts we tried exist.";
  return rs
    .map((r) =>
      r.ok
        ? `${r.url}: issuer ${r.issuer}. Registration endpoint: ${r.registrationEndpoint ?? "none listed"}. Client ID metadata documents: ${r.clientIdMetadata ? "yes" : "not listed"}.${r.scopes?.length ? ` Scopes: ${r.scopes.join(" ")}` : ""}`
        : `${r.url}: no metadata (${r.status ?? "no answer"})`,
    )
    .join("\n");
}

type Found = { product: string; pages: Opened[]; probes: ProbeResult[]; rounds: number; cutShort: boolean };

async function research(query: string, emit: Emit, read: Reader, signal: AbortSignal): Promise<Found> {
  const deadline = Date.now() + RESEARCH_MS;
  const typed = query.includes(".") ? cleanHost(query) : null;
  const { data: start } = await askJson({
    job: "quick",
    system: START,
    user: typed ? `${query}\nWeb address given: https://${typed}` : query,
    schema: Start,
    signal,
  });
  const site = typed ?? cleanHost(start.website);
  if (!site || (!start.found && !typed)) {
    throw new NotApplicable(`We could not work out which product "${query}" is.`, "Try its web address instead of its name.");
  }
  const home = ownDomain(site);
  emit({ t: "start", product: start.product, site: home });

  const pages: Opened[] = [];
  const tried: string[] = [];
  const seen = (u: string) => tried.some((t) => sameUrl(t, u)) || pages.some((p) => sameUrl(p.url, u));

  /** Opens several pages at once. Guesses that fail are not worth telling anyone about. */
  const open = async (urls: string[], quiet = false) => {
    const fresh = urls.filter((u) => cleanHost(u) && !seen(u)).filter((u, i, all) => all.findIndex((x) => sameUrl(x, u)) === i);
    const batch = fresh.slice(0, Math.max(0, MAX_PAGES - pages.length));
    tried.push(...batch);
    await Promise.all(
      batch.map(async (url) => {
        const r = await read(url, signal);
        if (!r.ok) {
          if (!quiet) emit({ t: "miss", url, why: r.why });
        } else if (!pages.some((p) => sameUrl(p.url, r.page.url) || p.text === r.page.text)) {
          pages.push(r.page);
          emit({ t: "read", url: r.page.url, title: r.page.title, words: r.page.text.split(/\s+/).length });
        }
      }),
    );
  };

  const hosts = [...likelyHosts(home), ...start.startAt.map((u) => cleanHost(u)).filter((h): h is string => !!h)];
  const [probes] = await Promise.all([
    probeHosts(hosts).then((r) => {
      emit({
        t: "probe",
        tried: new Set(r.map((x) => new URL(x.url).hostname)).size,
        found: r.filter((x) => x.ok).map((x) => ({ url: x.url, registration: !!x.registrationEndpoint })),
      });
      return r;
    }),
    open([...start.startAt.slice(0, 8), ...usualPlaces(home)], true),
  ]);

  let rounds = 1;
  let cutShort = false;
  while (rounds <= MAX_ROUNDS && pages.length && pages.length < MAX_PAGES) {
    if (Date.now() > deadline) {
      cutShort = true;
      break;
    }
    const links = rankLinks(pages, seen, home);
    if (!links.length) break;
    const { data: next } = await askJson({
      job: "quick",
      system: PICK,
      user: `Provider: ${start.product} (${home})\n\nAlready open:\n${pages.map((p) => `- ${p.url} ${p.title ?? ""}: ${p.text.slice(0, 260).replace(/\s+/g, " ")}`).join("\n")}\n\nLinks:\n${links.map((l) => `- ${l.url} ${l.text}`).join("\n")}`,
      schema: Pick,
      signal,
    });
    // It may follow a link we found, or guess on a site we are already reading. Nowhere else.
    const known = [home, ...pages.map((p) => ownDomain(new URL(p.url).hostname))];
    const allowed = next.open.filter((u) => links.some((l) => sameUrl(l.url, u)) || hostMatches(u, known)).slice(0, 7);
    const before = pages.length;
    if (allowed.length) await open(allowed);
    rounds++;
    if (next.done || pages.length === before) break;
  }
  if (!cutShort && pages.length && pages.length < ENOUGH_PAGES) {
    const ours = rankLinks(pages, seen, home, 40, 5).filter((l) => hostMatches(l.url, [home]) || isOwnDocs(l.url, home));
    await open(ours.slice(0, ENOUGH_PAGES - pages.length).map((l) => l.url), true);
  }
  return { product: start.product, pages, probes, rounds, cutShort };
}

type Checked = ReturnType<typeof settle> & { draft: Draft; model: string; weak: boolean };

/** Writes a draft and checks it. With notes, it is given its last draft and asked for a better one. */
async function write(query: string, found: Found, today: string, emit: Emit, signal: AbortSignal, opts: { second?: boolean; last?: { draft: Draft; notes: string[] } } = {}): Promise<Checked> {
  const each = Math.min(PAGE_CHARS, Math.floor(ALL_CHARS / found.pages.length));
  const sources = found.pages
    .map((p, i) => `<page n="${i + 1}" url="${p.url}">\n${p.title ? p.title + "\n" : ""}${excerpt(p.text, each)}\n</page>`)
    .join("\n\n");
  const lines = doors(found.pages);
  let told = 0;
  const { data, model, weak } = await askJson({
    job: "careful",
    system: WRITE,
    user: `Today is ${today}. The developer asked about: ${query} (${found.product})\n\n${sources}\n\n<tests>\n${describeProbes(found.probes)}\n</tests>${
      lines.length ? `\n\nA program picked these lines because they may say who can connect before a review. Settle "pilot" and "everyone" from them and the text around them first:\n${lines.map((l) => `- ${l.url}: "${l.line}"`).join("\n")}` : ""
    }${
      found.cutShort ? "\n\nResearch ran out of time. Say in unknowns what was not looked at." : ""
    }`,
    then: opts.last && { answer: { guide: opts.last.draft }, reply: REVIEW(opts.last.notes) },
    effort: opts.last ? "medium" : "low",
    strongOnly: opts.second,
    schema: Written,
    tidy: tidyWritten,
    signal,
    onText: (soFar) => {
      const words = soFar.split(/\s+/).length;
      if (words < told + 40) return;
      told = words;
      emit({ t: "words", words });
    },
    onRedo: (why, model) => {
      told = 0;
      emit({ t: "redo", why, model });
    },
  });
  if (!data.guide) {
    throw new NotApplicable(data.noGuide?.reason ?? "The pages we could open do not describe OAuth apps for this product.", data.noGuide?.instead);
  }
  emit({ t: "checking" });
  return { ...settle(data.guide, { pages: found.pages, probes: found.probes, today }), draft: data.guide, model, weak };
}

const count = (c: Checked) => {
  const lost = c.guide.facts.filter((f) => f.status === "unconfirmed").length;
  return { lost, confirmed: c.guide.facts.length - lost };
};

export async function investigate(query: string, emit: Emit, opts: { signal?: AbortSignal; read?: Reader; onFirst?: (g: Guide) => Promise<void> } = {}): Promise<Guide> {
  const started = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  const limit = AbortSignal.timeout(TOTAL_MS);
  const signal = opts.signal ? AbortSignal.any([limit, opts.signal]) : limit;

  const found = await research(query, emit, opts.read ?? readPage, signal);
  if (!found.pages.length) {
    throw new NotApplicable(`We could not open any pages for ${found.product}.`, "If you know where its developer docs are, try that web address.");
  }
  emit({ t: "writing", pages: found.pages.length });
  let best = await write(query, found, today, emit, signal);
  const finished = (c: Checked, notes?: string[]): Guide => ({
    ...c.guide,
    slug: slugify(c.guide.name),
    composioManaged: composioStatus(c.guide.name),
    origin: "agent",
    createdOn: today,
    run: {
      query,
      seconds: Math.round((Date.now() - started) / 1000),
      rounds: found.rounds,
      pages: found.pages.map(({ url, title }) => ({ url, title })),
      probes: found.probes.length,
      model: c.model,
      adjustments: c.adjustments,
      notes,
      weak: c.weak || undefined,
    },
  });

  // Second draft. A good first one goes back with notes. One from the safety net is started
  // over, because a better model that edits a weak draft keeps its mistakes.
  let notes: string[] | undefined;
  if (started + TOTAL_MS - Date.now() > REVIEW_NEEDS_MS) {
    const own = [ownDomain(new URL(best.guide.website).hostname), ...best.guide.officialDomains];
    const sent = best.weak ? undefined : notesOn(best.guide, found.pages, own);
    // A second draft can wait on a busy model. The first is checked, so nobody else has to.
    await opts.onFirst?.(finished(best));
    emit(sent ? { t: "review", notes: sent } : { t: "again" });
    const again = (opts: { second?: boolean; last?: { draft: Draft; notes: string[] } }) =>
      write(query, found, today, emit, AbortSignal.any([signal, AbortSignal.timeout(REVIEW_MS)]), opts);
    const noWorse = (c: Checked) => {
      const [a, b] = [count(best), count(c)];
      return b.lost <= a.lost && b.confirmed >= a.confirmed - 2;
    };
    try {
      const second = await again({ second: true, last: sent && { draft: best.draft, notes: sent } });
      if (best.weak ? count(second).confirmed >= 4 : noWorse(second)) {
        best = second;
        notes = sent;
      }
    } catch (e) {
      // The first draft is already checked, so there is something to show.
      console.warn("second draft failed", (e as Error).message);
    }
    // No better model was free, or their daily allowance is gone. The small one can still fix what code can point at.
    if (best.weak && !signal.aborted && started + TOTAL_MS - Date.now() > REVIEW_NEEDS_MS) {
      const fixes = notesOn(best.guide, found.pages, own);
      emit({ t: "review", notes: fixes });
      try {
        const second = await again({ last: { draft: best.draft, notes: fixes } });
        if (!second.weak || noWorse(second)) {
          best = second;
          notes = fixes;
        }
      } catch (e) {
        console.warn("third draft failed", (e as Error).message);
      }
    }
  }

  emit({ t: "checked", confirmed: count(best).confirmed, total: best.guide.facts.length, adjustments: best.adjustments });
  return finished(best, notes);
}

export { ModelError };
