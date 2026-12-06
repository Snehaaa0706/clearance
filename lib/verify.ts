import type { Draft, DraftFact, Fact, Guide } from "./schema";

/**
 * The model proposes facts. This file decides which ones count.
 *
 * Nothing in here asks a model anything. A fact is confirmed when its exact words
 * are on a page we fetched, or when our own server saw the endpoint respond.
 */

export type Page = { url: string; title?: string; text: string };
export type ProbeResult = {
  url: string;
  ok: boolean;
  issuer?: string;
  registrationEndpoint?: string | null;
  clientIdMetadata?: boolean;
  scopes?: string[];
  status?: number;
};

export function normalise(s: string) {
  return s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1") // markdown links: keep the words
    .replace(/[*_`#|\\]/g, " ")
    .replace(/[‘’′]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―]/g, "-")
    .replace(/ |​/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function sameUrl(a: string, b: string) {
  const strip = (u: string) => {
    try {
      const x = new URL(u);
      return (x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "")).toLowerCase();
    } catch {
      return u;
    }
  };
  return strip(a) === strip(b);
}

export function hostMatches(url: string, domains: string[]) {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return domains.some((d) => {
    const bare = d.toLowerCase().replace(/^\*?\./, "").replace(/^www\./, "");
    return host === bare || host.endsWith("." + bare);
  });
}

/** Shared hosts prove nothing about who wrote the page, however the model labels them. */
const NEVER_OFFICIAL = [
  "medium.com", "dev.to", "reddit.com", "stackoverflow.com", "youtube.com", "substack.com",
  "quora.com", "x.com", "twitter.com", "github.io", "wordpress.com", "notion.site", "gist.github.com",
];

/** Services that host a company's docs at company.service.tld. */
const DOCS_HOSTS = ["readme.io", "gitbook.io", "zendesk.com", "helpscoutdocs.com", "freshdesk.com", "stoplight.io", "document360.io", "mintlify.app", "redocly.app", "apidog.io"];

/** "pipedrive.readme.io" is Pipedrive's. We can see that without asking the model. */
export function isOwnDocs(url: string, ownDomain: string) {
  const host = new URL(url).hostname.toLowerCase();
  const brand = ownDomain.split(".")[0].toLowerCase();
  const service = DOCS_HOSTS.find((d) => host.endsWith("." + d));
  if (!service || brand.length < 3) return false;
  const rest = host.slice(0, -service.length - 1).split("-").filter((w) => !/^(docs?|api|dev|developers?|help|support)$/.test(w));
  return rest.join("-") === brand;
}

export function checkFact(
  fact: DraftFact,
  ctx: { pages: Page[]; probes: ProbeResult[]; officialDomains: string[]; ownDomain: string; today: string },
): Fact {
  const done = (status: Fact["status"], note?: string): Fact => ({
    ...fact,
    status,
    checkedOn: ctx.today,
    ...(note ? { note } : {}),
  });

  if (fact.from === "probe") {
    const hit = ctx.probes.find((p) => sameUrl(p.url, fact.url));
    if (!hit) return done("unconfirmed", "The guide mentions a test that was never run.");
    return done("tested", hit.ok ? undefined : `The endpoint answered ${hit.status ?? "nothing"}.`);
  }

  // A live run never opens forms, so it cannot claim to have done so.
  if (fact.from === "form") return done("unconfirmed", "Live runs do not open sign-in forms.");

  if (!fact.anchor || normalise(fact.anchor).split(" ").length < 2) {
    return done("unconfirmed", "No exact wording was given to check.");
  }
  const words = normalise(fact.anchor);
  const says = (p?: Page) => !!p && normalise(p.text).includes(words);
  const cited = ctx.pages.find((p) => sameUrl(p.url, fact.url));
  if (!says(cited)) {
    // A real line with the wrong address on it. Point at the page that has it, if only one does.
    const others = words.split(" ").length >= 4 ? ctx.pages.filter(says) : [];
    if (others.length === 1) return checkFact({ ...fact, url: others[0].url }, ctx);
    return done("unconfirmed", cited ? "The wording was not found on the page." : "This page was not opened during the run.");
  }
  const own = hostMatches(fact.url, [ctx.ownDomain]) || isOwnDocs(fact.url, ctx.ownDomain);
  const declared = hostMatches(fact.url, ctx.officialDomains);
  const shared = hostMatches(fact.url, NEVER_OFFICIAL.filter((d) => d !== ctx.ownDomain));
  return done(own || (declared && !shared) ? "official" : "third_party");
}

/** A digit is not enough: "up to 10 callback URLs" says nothing about waiting. */
const TIME_WORDS = /\b(minute|hour|day|week|month)s?\b/i;

/**
 * Turns a draft into a guide, pulling back anything the evidence does not carry.
 * Every change is written down and shown to the reader.
 */
export function settle(
  draft: Draft,
  ctx: { pages: Page[]; probes: ProbeResult[]; today: string },
): { guide: Omit<Guide, "slug" | "composioManaged" | "origin" | "createdOn">; adjustments: string[] } {
  const ownDomain = new URL(draft.website).hostname.replace(/^www\./, "");
  const adjustments: string[] = [];
  const facts = draft.facts.map((f) =>
    checkFact(f, { ...ctx, ownDomain, officialDomains: draft.officialDomains }),
  );
  const byId = new Map(facts.map((f) => [f.id, f]));
  const keep = (ids: string[]) => ids.filter((id) => byId.has(id));
  const confirmed = (ids: string[]) => ids.map((id) => byId.get(id)).filter((f) => f && f.status !== "unconfirmed") as Fact[];
  const firstParty = (ids: string[]) => confirmed(ids).filter((f) => f.status !== "third_party");

  const lost = facts.filter((f) => f.status === "unconfirmed").length;
  if (lost) adjustments.push(`${lost} of ${facts.length} facts could not be confirmed and are marked as such.`);

  const paths = draft.paths.map((p) => ({
    ...p,
    stages: p.stages.map((s) => {
      const ids = keep(s.facts);
      const next = { ...s, facts: ids };
      const where = `"${p.goal}", ${s.key} stage`;

      if (next.waitBasis === "published" && !confirmed(ids).some((f) => TIME_WORDS.test(f.anchor ?? ""))) {
        next.waitBasis = next.waitDays === null ? "unknown" : "estimate";
        next.waitText = undefined;
        adjustments.push(`${where}: the wait was labelled as published, but no confirmed source gives a time.`);
      }
      // "There is no review" is a claim too. Silence in the docs is not evidence of it.
      if (next.waitBasis === "none" && s.key !== "you" && firstParty(ids).length === 0) {
        next.waitBasis = "unknown";
        next.waitDays = null;
        next.waitText = undefined;
        adjustments.push(`${where}: "no wait" was changed to unknown because no provider source backs it.`);
      }
      if (next.reach === "closed" && firstParty(ids).length === 0) {
        next.reach = "conditional";
        adjustments.push(`${where}: "closed" was softened because no provider source backs it.`);
      }
      if (next.waitBasis === "none") next.waitDays = 0;
      if (next.waitBasis === "unknown") next.waitDays = null;
      return next;
    }),
  }));

  // A registration endpoint is a lead, not a route. Xero has one that its own docs do not
  // offer to developers. Only tell people to skip the form if a provider page says they can.
  const unknowns = [...draft.unknowns];
  let skip = draft.skip ? { ...draft.skip, facts: keep(draft.skip.facts) } : undefined;
  if (skip && !firstParty(skip.facts).some((f) => f.from === "page")) {
    unknowns.unshift({
      question: "Can you skip registering an app?",
      matters: "We saw signs that clients can register themselves, but no provider page that offers it to developers like you.",
      ask: "Try connecting once with the client you plan to ship. If it works, look for terms that cover your use.",
    });
    skip = undefined;
    adjustments.push("A shortcut that skips registration was moved to open questions because no provider page offers it.");
  }

  // Links come from a model that has been reading the open web. Keep them on the provider's sites.
  const trusted = [ownDomain, ...draft.officialDomains.filter((d) => !NEVER_OFFICIAL.includes(d.toLowerCase()))];
  const safeLink = (u?: string) =>
    u?.startsWith("https://") && (hostMatches(u, trusted) || ctx.pages.some((p) => sameUrl(p.url, u))) ? u : undefined;

  const pathKeys = new Set(paths.map((p) => p.key));
  return {
    adjustments,
    guide: {
      ...draft,
      portal: safeLink(draft.portal),
      facts,
      paths,
      trapFacts: keep(draft.trapFacts),
      skip,
      unknowns,
      steps: draft.steps.map((s) => {
        const only = s.paths?.filter((k) => pathKeys.has(k));
        return { ...s, url: safeLink(s.url), paths: only?.length ? only : undefined, facts: keep(s.facts) };
      }),
      stuck: draft.stuck.map((s) => ({ ...s, facts: keep(s.facts) })),
    },
  };
}

/** Opens the source at the exact line in browsers that support text fragments. */
export function deepLink(f: Pick<Fact, "url" | "anchor" | "from">) {
  if (f.from !== "page" || !f.anchor || f.url.includes("#")) return f.url;
  return `${f.url}#:~:text=${encodeURIComponent(f.anchor).replace(/-/g, "%2D")}`;
}
