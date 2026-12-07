import type { Draft, DraftFact, Fact, Guide, Step } from "./schema";
import { BAND_LABEL, band } from "./time";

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
    .replace(/ (?=[.,:;!?)])/g, "") // "**Client ID**: yours" and "Client ID: yours" are the same words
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

const SMALL_WORDS = new Set("the and for you are can not has its how per but was our use about after before being does each every from have into only other over than that their them then there these they this those when which will with your must".split(" "));
const NUMBERS: Record<string, string> = { one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10" };
const keywords = (s: string) =>
  new Set(
    (normalise(s).match(/[a-z]+|\d+/g) ?? [])
      .filter((w) => (w.length >= 3 || /\d/.test(w)) && !SMALL_WORDS.has(w))
      .map((w) => NUMBERS[w] ?? w.slice(0, 5)),
  );

/**
 * Asked to fix a bad quote, a model will sometimes pick any line that exists. A line that
 * shares no word or number with the claim, or only asks a question, is not support for it.
 */
export function bearsOn(claim: string, anchor: string) {
  if (anchor.trim().endsWith("?")) return false;
  const c = keywords(claim);
  return [...keywords(anchor)].some((w) => c.has(w));
}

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

  // One word proves little. An exact endpoint address proves plenty.
  if (!fact.anchor || (normalise(fact.anchor).split(" ").length < 2 && !/^https:\/\/[^\s/]+\/\S{4,}$/.test(fact.anchor.trim()))) {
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
  if (!bearsOn(fact.claim, fact.anchor)) return done("unconfirmed", "The quoted line is on the page but does not support this.");
  const own = hostMatches(fact.url, [ctx.ownDomain]) || isOwnDocs(fact.url, ctx.ownDomain);
  const declared = hostMatches(fact.url, ctx.officialDomains);
  const shared = hostMatches(fact.url, NEVER_OFFICIAL.filter((d) => d !== ctx.ownDomain));
  return done(own || (declared && !shared) ? "official" : "third_party");
}

/** A digit is not enough: "up to 10 callback URLs" says nothing about waiting. */
const TIME_WORDS = /\b(minute|hour|day|week|month)s?\b/i;

/** A line that tells you outsiders can connect, or talks about review one way or the other. */
const SAYS_WHO_CAN = /\b(any|all|every) ([a-z]+ )?(users?|accounts?|compan|customers?|workspaces?|organi[sz]ations?|teams?|stores?|members?)|\banyone\b|review|approv|verif|certif|publish|distribut|unlisted|public|self-serve|immediately|instantly|up to \d/i;

/** "No approval needed", in the ways a model puts it. */
export const NO_REVIEW = /\b(no|not|without|skips?|bypass(es)?|never)\b[^.]{0,40}\b(approv|review|verif|certif)\w*/i;
/** The part of a sentence that promises it: "without provider approval", "with no waiting for review". */
const PROMISE = /[,;]? (with no|without|and no|no)\b[^.,;]*\b(approv|review|verif|certif)\w*[^.,;]*/gi;
const ADMITS_IT = /mention|silent|do(es)? not say/i;
/** Whether any confirmed line talks about review at all. If none does, nobody can say there is none. */
export const knowsAboutReview = (facts: Fact[]) => facts.some((f) => f.status !== "unconfirmed" && /review|approv|verif/i.test(f.anchor ?? ""));

/**
 * Takes out "no review needed" when no confirmed line talks about review. Saved guides go
 * through this again when they are opened, so an old one is held to the same rule.
 */
export function withoutPromises<P extends { stages: { summary: string }[] }>(g: { headline: string; paths: P[]; facts: Fact[] }) {
  const promises = (t: string) => !knowsAboutReview(g.facts) && NO_REVIEW.test(t) && !ADMITS_IT.test(t);
  let headline = g.headline;
  if (promises(headline)) {
    const all = headline.match(/[^.!?]+[.!?]*/g) ?? [headline];
    const rest = all.filter((t) => !promises(t)).join("").trim() || headline.replace(PROMISE, "").trim();
    // What is left may name a review. Then there is nothing to be silent about.
    headline = /review|approv|verif|certif/i.test(rest) && !promises(rest) ? rest : `${promises(rest) ? "" : rest + " "}The docs mention no review. Test with one outside customer before you promise a date.`;
  }
  const paths = g.paths.map((p) => ({ ...p, stages: p.stages.map((s) => (promises(s.summary) ? { ...s, summary: s.summary.replace(PROMISE, "") } : s)) }));
  return { headline, paths };
}

const WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20, fifty: 50, hundred: 100, thousand: 1000 };
const PEOPLE = "customers?|users?|workspaces?|accounts?|organi[sz]ations?|compan(?:y|ies)|teams?|installs?|stores?|people|connections?|tenants?|members?";
const SIZE = new RegExp(`\\b(\\d[\\d,]*|${Object.keys(WORDS).join("|")}) (?:[a-z]+ ){0,2}(?:${PEOPLE})\\b`, "gi");

/** "Five customers", "100 active users": how many something lets in. "One customer" is only a way of speaking. */
export const claimsOfSize = (text: string) =>
  [...text.matchAll(SIZE)]
    .map((m) => ({ text: m[0], n: WORDS[m[1].toLowerCase()] ?? Number(m[1].replace(/,/g, "")) }))
    .filter((c) => c.n > 1);

/** The sizes that the evidence and the limits give. */
export const sizes = (g: { facts: Fact[]; paths: { stages: { limit?: string }[] }[] }) =>
  new Set(
    [...g.facts.filter((f) => f.status !== "unconfirmed").flatMap((f) => [f.claim, f.anchor ?? ""]), ...g.paths.flatMap((p) => p.stages.map((s) => s.limit ?? ""))]
      .flatMap(claimsOfSize)
      .map((c) => c.n),
  );

/** A provider's step describes waiting. If it tells you to press something, it is yours. */
const TELLS_YOU_TO = /^(go|open|click|complete|submit|select|fill|send|navigate|upload|enter|choose|visit|press)\b/i;

/** Work that happens behind the developer's own login. An agent can prepare it, not do it. */
const NEEDS_A_LOGIN = /\b(save|store|copy|rotate)\b.{0,30}\b(credentials?|secrets?|keys?)\b|\b(create|register|set up|add|open|generate|switch)\b.{0,40}\b(app|application|client|credentials?|account|project|secrets?|keys?)\b|\b(submit|apply for|pay|upgrade|buy|purchase|accept|agree|sign (in|up)|log in|publish)\b/i;

/** "Hand the agent your client secret." No. */
const HANDS_OVER_A_SECRET = /\b(hand|give|paste|share|provide|pass|send)\b[^.]{0,80}\b(secret|password|private key|signing key)\b/i;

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
  const all = draft.facts.map((f) =>
    checkFact(f, { ...ctx, ownDomain, officialDomains: draft.officialDomains }),
  );
  // The same line twice looks like more evidence than there is.
  const twin = new Map(all.map((f) => [f.id, all.find((o) => o.url === f.url && o.anchor === f.anchor && normalise(o.claim) === normalise(f.claim))!.id]));
  const facts = all.filter((f) => twin.get(f.id) === f.id);
  const byId = new Map(facts.map((f) => [f.id, f]));
  const keep = (ids: string[]) => [...new Set(ids.flatMap((id) => twin.get(id) ?? []))];
  const confirmed = (ids: string[]) => ids.map((id) => byId.get(id)).filter((f) => f && f.status !== "unconfirmed") as Fact[];
  const firstParty = (ids: string[]) => confirmed(ids).filter((f) => f.status !== "third_party");

  const lost = facts.filter((f) => f.status === "unconfirmed").length;
  if (lost) adjustments.push(`${lost} of ${facts.length} facts could not be confirmed and are marked as such.`);

  let silent = false;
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
      // A label, not a paragraph. Without it the number of days is shown.
      if (next.waitText && next.waitText.length > 60 && next.waitDays !== null) next.waitText = undefined;
      // "No wait" says it. Anything the model adds here is a claim nobody checked.
      if (next.waitBasis === "none") next.waitText = undefined;
      if (next.waitBasis === "none" && s.key !== "you" && !firstParty(ids).some((f) => SAYS_WHO_CAN.test(f.anchor ?? ""))) {
        next.waitText = "no review mentioned";
        silent = true;
        adjustments.push(`${where}: "no wait" now reads "no review mentioned". The pages are silent, which is not the same as saying there is none.`);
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
  const told = withoutPromises({ headline: draft.headline, paths, facts });
  if (told.headline !== draft.headline) {
    adjustments.push("The headline promised there is no review. No page says so, so we took that out.");
    silent = true;
  }
  const known = sizes({ facts, paths });
  const made = claimsOfSize(told.headline).filter((c) => !known.has(c.n));
  if (made.length) {
    const rest = (told.headline.match(/[^.!?]+[.!?]*/g) ?? []).filter((t) => !made.some((c) => t.includes(c.text))).join("").trim();
    const [first, any] = [BAND_LABEL[band(told.paths[0], "pilot")], BAND_LABEL[band(told.paths[0])]];
    told.headline = rest || `First customers: ${first.toLowerCase()}. Any customer: ${any.toLowerCase()}.`;
    adjustments.push(`The headline said "${made[0].text}". No source gives that number, so we took it out.`);
  }
  if (silent) {
    unknowns.unshift({
      question: "Is there a review the docs do not mention?",
      matters: "None of the pages we read say that outside customers can connect without one. They do not mention one either.",
      ask: "Before you promise a date, have one person at another company connect their real account.",
    });
  }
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
      headline: told.headline,
      portal: safeLink(draft.portal),
      facts,
      paths: told.paths,
      trapFacts: keep(draft.trapFacts),
      skip,
      unknowns,
      needs: draft.needs?.map((n) => {
        const only = n.paths?.filter((k) => pathKeys.has(k));
        const ids = keep(n.facts);
        // A price is a fact like any other.
        if (n.cost && !confirmed(ids).length) adjustments.push(`"${n.what}": the cost was taken out because no confirmed source backs it.`);
        return { ...n, facts: ids, cost: confirmed(ids).length ? n.cost : undefined, paths: only?.length ? only : undefined };
      }),
      steps: draft.steps.flatMap((s): Step[] => {
        const only = s.paths?.filter((k) => pathKeys.has(k));
        if (s.owner === "agent" && NEEDS_A_LOGIN.test(s.title)) {
          adjustments.push(`"${s.title}" was given to an agent. It needs your login, so it is yours.`);
          s = { ...s, owner: "you", why: s.why ?? "It happens behind your login." };
        }
        if (s.owner === "provider" && TELLS_YOU_TO.test(s.how)) {
          const rest = { url: safeLink(s.url), paths: only?.length ? only : undefined, facts: keep(s.facts) };
          return [
            { ...s, ...rest, owner: "you", why: "It goes out in your company's name." },
            { ...rest, url: undefined, stage: s.stage, title: `${draft.name} reviews it`, owner: "provider", how: "Watch the contact address you gave, and answer their questions quickly.", done: "They confirm it is approved." },
          ];
        }
        if (s.owner === "agent" && HANDS_OVER_A_SECRET.test(s.how)) {
          adjustments.push(`"${s.title}" told you to give an agent a secret. We added how to avoid that.`);
          s = { ...s, how: `${s.how} Do not paste the secret into the agent. Put it in an environment variable and give the agent the variable's name.` };
        }
        return [{ ...s, url: safeLink(s.url), paths: only?.length ? only : undefined, facts: keep(s.facts) }];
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
