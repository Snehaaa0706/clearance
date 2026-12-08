import assert from "node:assert/strict";
import { test } from "node:test";
import { library } from "../lib/library";
import { cleanHost, isPrivateAddress } from "../lib/probe";
import { formatWork, reach, sayReach } from "../lib/time";
import { bareName, composioStatus, findInLibrary, queue } from "../lib/catalog";
import { doors, isWeaker, notesOn } from "../lib/review";
import { withFinish } from "../lib/finish";
import { toMarkdown } from "../lib/markdown";
import { tidyWritten } from "../lib/tidy";
import { bearsOn, checkFact, claimsOfSize, deepLink, isOwnDocs, normalise, settle, sizes } from "../lib/verify";
import { draft, PAGES, PROBES } from "./fixtures";

const ctx = { pages: PAGES, probes: PROBES, officialDomains: ["docs.acme.test"], ownDomain: "acme.test", today: "2026-12-07" };
const fact = (o: object) => ({ id: "f1", claim: "The review of a client ID took 5 business days, or three weeks", from: "page" as const, url: "https://docs.acme.test/review", ...o });

test("a fact is confirmed only when its words are on the page we opened", () => {
  assert.equal(checkFact(fact({ anchor: "Review takes up to 5 business days" }), ctx).status, "official");
  assert.equal(checkFact(fact({ anchor: "Review takes up to 2 business days" }), ctx).status, "unconfirmed");
  assert.equal(checkFact(fact({ anchor: "Reviews are instant", url: "https://docs.acme.test/other" }), ctx).status, "unconfirmed");
  assert.equal(checkFact(fact({}), ctx).status, "unconfirmed");
});

test("typography and markdown do not break a match", () => {
  assert.equal(normalise("You’ll need **ten**\n customers – [see pricing](https://x.test)"), "you'll need ten customers - see pricing");
});

test("a page on a shared host is never official, whatever the model says", () => {
  const f = checkFact(fact({ url: "https://medium.com/acme-review", anchor: "it took us three weeks" }), { ...ctx, officialDomains: ["medium.com"] });
  assert.equal(f.status, "third_party");
});

test("the model cannot claim a test that did not run", () => {
  assert.equal(checkFact(fact({ from: "probe", url: "https://nope.acme.test/.well-known/openid-configuration" }), ctx).status, "unconfirmed");
  assert.equal(checkFact(fact({ from: "probe", url: PROBES[0].url }), ctx).status, "tested");
  assert.equal(checkFact(fact({ from: "form" }), ctx).status, "unconfirmed");
});

test("claims without support are pulled back and the change is recorded", () => {
  const { guide, adjustments } = settle(draft(), ctx);
  const [you, pilot, everyone] = guide.paths[0].stages;
  assert.equal(you.waitBasis, "none");
  assert.equal(pilot.waitBasis, "unknown", "no source for 'no wait'");
  assert.equal(pilot.waitDays, null);
  assert.equal(everyone.waitBasis, "published");
  assert.equal(guide.skip, undefined, "a probe alone is not enough to say skip the form");
  assert.match(guide.unknowns[0].question, /skip registering/);
  assert.equal(guide.steps[1].url, undefined, "off-site link removed");
  assert.equal(adjustments.length, 3);
});

test("a published wait needs a source that gives a time", () => {
  const d = draft();
  d.paths[0].stages[2].facts = ["f1"];
  const s = settle(d, ctx).guide.paths[0].stages[2];
  assert.equal(s.waitBasis, "estimate");
});

test("probe targets are limited to public hostnames", () => {
  for (const bad of ["localhost", "127.0.0.1", "http://169.254.169.254/latest", "[::1]", "foo.internal", "user:pw@acme.test", "acme.test:8080", "nodots"]) assert.equal(cleanHost(bad), null, bad);
  assert.equal(cleanHost("https://MCP.Acme.com/path"), "mcp.acme.com");
  for (const ip of ["10.0.0.1", "172.20.0.1", "192.168.1.1", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ["8.8.8.8", "172.32.0.1", "2606:4700::1111"]) assert.ok(!isPrivateAddress(ip), ip);
});

test("library: 8 guides, every reference resolves, every fact confirmed", () => {
  assert.equal(library.length, 8);
  assert.equal(library.length + queue.length, 100);
  for (const g of library) {
    const ids = new Set(g.facts.map((f) => f.id));
    const used = [g.trapFacts, g.skip?.facts ?? [], ...g.paths.flatMap((p) => p.stages.map((s) => s.facts)), ...g.steps.map((s) => s.facts), ...g.stuck.map((s) => s.facts)].flat();
    for (const id of used) assert.ok(ids.has(id), `${g.slug} ${id}`);
    for (const f of g.facts) {
      assert.notEqual(f.status, "unconfirmed", `${g.slug} ${f.id}`);
      if (f.from === "page") assert.ok(f.anchor, `${g.slug} ${f.id}`);
    }
    for (const p of g.paths) {
      assert.deepEqual(p.stages.map((s) => s.key), ["you", "pilot", "everyone"]);
      assert.ok(g.steps.some((s) => !s.paths || s.paths.includes(p.key)), `${g.slug} ${p.key} has no steps`);
    }
    for (const s of g.steps) assert.equal(s.owner === "you", Boolean(s.why), `${g.slug}: "${s.title}" needs a reason only if it is yours`);
  }
});

test("the answer comes from the stages, as a time you can plan with", () => {
  const b = (slug: string) => library.find((g) => g.slug === slug)!.paths.map((p) => sayReach(p));
  assert.deepEqual(b("gmail"), ["up to 12 days", "roughly 8 weeks"], "a guess is not a ceiling");
  assert.deepEqual(b("spotify"), ["closed to most teams"]);
  assert.deepEqual(b("xero"), ["wait not published"], "one unknown wait makes the whole answer unknown");
  assert.deepEqual(b("github"), ["up to 45 min", "up to 1.5 hr"]);
});

test("names and web addresses find the same guide", () => {
  for (const q of ["Slack", "slack.com", "https://www.slack.com/pricing", "docs.slack.dev"]) assert.equal(findInLibrary(q)?.slug, "slack", q);
  assert.equal(findInLibrary("Slackbot"), undefined);
  assert.equal(bareName("example.co.uk"), "example");
  assert.equal(bareName("Monday.com is great"), "Monday.com is great");
});

test("Composio status is not guessed for near matches", () => {
  assert.equal(composioStatus("HubSpot"), true);
  assert.equal(composioStatus("Pipedrive"), false);
  assert.equal(composioStatus("Microsoft Outlook"), null);
});

test("small things", () => {
  assert.equal(formatWork([15, 30]), "15–30 min");
  assert.equal(formatWork([960, 1920]), "2–4 days");
  assert.equal(formatWork([0, 0]), "no extra work");
  assert.equal(deepLink({ url: "https://a.test/x", anchor: "third-party, really", from: "page" }), "https://a.test/x#:~:text=third%2Dparty%2C%20really");
});

test("a line has to bear on the claim, not only exist", () => {
  assert.ok(!bearsOn("Refresh tokens must be replaced on every call.", "Is there a deadline for making these changes?"));
  assert.ok(!bearsOn("Review takes a week.", "Open Settings and click"));
  assert.ok(bearsOn("Review takes up to five business days.", "up to 5 business days"));
  for (const g of library) for (const f of g.facts) if (f.from === "page") assert.ok(bearsOn(f.claim, f.anchor!), `${g.slug} ${f.id}`);
});

test("silence about review is shown as silence", () => {
  const d = draft();
  d.paths[0].stages[1] = { ...d.paths[0].stages[1], facts: ["f1"] };
  const { guide, adjustments } = settle(d, { pages: PAGES, probes: [], today: "2026-12-07" });
  // "immediately" is in that line, so it counts. Swap in one that says nothing about who can connect.
  assert.equal(guide.paths[0].stages[1].waitText, undefined);
  d.facts[0].anchor = "Open Settings and click Create app";
  const quiet = settle(d, { pages: PAGES, probes: [], today: "2026-12-07" });
  assert.equal(quiet.guide.paths[0].stages[1].waitText, "no review mentioned");
  assert.ok(quiet.guide.unknowns.some((u) => /review the docs do not mention/.test(u.question)));
  assert.ok(quiet.adjustments.length > adjustments.length);
});

test("formatting around a word does not hide it", () => {
  // How Calendly's docs arrive, and how a model quotes them.
  const text = "* `code_verifier`: the verifier that you generated in step 1\n3. On the **OAuth apps** tab, select **Create OAuth app**.\n* **Client ID**: your app's identifier.";
  for (const said of ["code_verifier: the verifier that you generated in step 1", "On the OAuth apps tab, select Create OAuth app.", "Client ID: your app's identifier"]) {
    assert.ok(normalise(text).includes(normalise(said)), said);
  }
});

test("a headline cannot turn silence into a promise", () => {
  const d = draft();
  d.headline = "You can register this in one sitting with no waiting for review.";
  d.facts = d.facts.filter((f) => f.id === "f1");
  const quiet = settle(d, { pages: PAGES, probes: [], today: "2026-12-07" });
  assert.equal(quiet.guide.headline, "You can register this in one sitting. The docs mention no review. Test with one outside customer before you promise a date.");
  // These are things models really wrote.
  for (const [said, kept] of [
    ["You can register your OAuth app in minutes. Instant access for external customers without app reviews or waiting.", "You can register your OAuth app in minutes."],
    ["Sandbox and Production are fully self-serve with no manual provider approval required.", "Sandbox and Production are fully self-serve"],
    ["Private apps bypass review entirely.", ""],
  ]) {
    const h = settle({ ...d, headline: said }, { pages: PAGES, probes: [], today: "2026-12-07" }).guide.headline;
    assert.ok(h.startsWith(kept) && h.endsWith("The docs mention no review. Test with one outside customer before you promise a date."), h);
    assert.doesNotMatch(h, /without app reviews|approval required|bypass/);
  }
  const honest = "Registration is self-serve. The docs mention no review process before real users can connect.";
  assert.equal(settle({ ...d, headline: honest }, { pages: PAGES, probes: [], today: "2026-12-07" }).guide.headline, honest);
  d.paths[0].stages[2].summary = "Open it to all users without provider approval.";
  assert.equal(settle(d, { pages: PAGES, probes: [], today: "2026-12-07" }).guide.paths[0].stages[2].summary, "Open it to all users.");
  const told = { ...draft(), headline: d.headline };
  told.facts = told.facts.map((f) => (f.id === "f2" ? { ...f, anchor: "Review takes up to 5 business days" } : f));
  const knows = settle(told, { pages: PAGES, probes: [], today: "2026-12-07" });
  assert.equal(knows.guide.headline, d.headline, "left alone when a confirmed line talks about review");
});

test("a model's own words never stand in for a wait", () => {
  const d = draft();
  d.paths[0].stages[0] = { ...d.paths[0].stages[0], waitBasis: "none", waitDays: 0, waitText: "No approval is required." };
  const { guide } = settle(d, { pages: PAGES, probes: [], today: "2026-12-07" });
  assert.equal(guide.paths[0].stages[0].waitText, undefined);
});

test("an exact endpoint address counts as a quote", () => {
  const page = { url: "https://docs.acme.test/endpoints", text: "Send people to https://auth.acme.test/oauth/authorize first." };
  const f = fact({ claim: "Authorization happens at auth.acme.test/oauth/authorize.", url: page.url, anchor: "https://auth.acme.test/oauth/authorize" });
  assert.equal(checkFact(f, { ...ctx, pages: [page] }).status, "official");
  assert.equal(checkFact({ ...f, anchor: "Send" }, { ...ctx, pages: [page] }).status, "unconfirmed");
});

test("asking again keeps the better supported guide", () => {
  const g = library[0];
  const run = { query: "x", seconds: 1, rounds: 1, pages: [], probes: 0, model: "m", adjustments: [] };
  const good = { ...g, run };
  const shaky = { ...good, facts: g.facts.map((f, i) => (i ? f : { ...f, status: "unconfirmed" as const })) };
  assert.ok(isWeaker(shaky, good));
  assert.ok(!isWeaker(good, shaky));
  assert.ok(!isWeaker(good, good), "an equal one replaces it, so the date moves on");
  assert.ok(isWeaker({ ...good, run: { ...run, weak: true } }, shaky));
});

test("every guide ends with a working connection, not a client ID", () => {
  for (const g of library.map(withFinish)) {
    for (const p of g.paths) {
      const steps = g.steps.filter((s) => !s.paths || s.paths.includes(p.key));
      const last = steps.findIndex((s) => /Composio/.test(s.how) && /Active/.test(s.done));
      if (/\bMCP\b/.test(p.goal)) assert.equal(last, -1, `${g.slug} ${p.key} has nothing to paste`);
      else assert.ok(last > 0, `${g.slug} ${p.key}`);
      const order = steps.map((s) => ["you", "pilot", "everyone"].indexOf(s.stage));
      assert.deepEqual(order, [...order].sort(), `${g.slug} ${p.key}: stages out of order`);
    }
    assert.ok(g.needs?.length, g.slug);
    for (const n of g.needs ?? []) assert.ok(n.facts.every((id) => g.facts.some((f) => f.id === id)), `${g.slug}: ${n.what}`);
    for (const n of g.needs ?? []) assert.ok(!n.cost || n.facts.length, `${g.slug}: a cost needs a source`);
  }
  assert.equal(withFinish(withFinish(library[1])).steps.length, withFinish(library[1]).steps.length);
});

test("a cost without a confirmed source is taken out", () => {
  const d = { ...draft(), needs: [{ what: "A paid plan", cost: "$99 a month", facts: ["f3"] }, { what: "A reviewed app", cost: "Paid", facts: ["f1"] }] };
  const { guide, adjustments } = settle(d, { pages: PAGES, probes: [], today: "2026-12-07" });
  assert.deepEqual(guide.needs!.map((n) => n.cost), [undefined, "Paid"]);
  assert.ok(adjustments.some((a) => a.includes("A paid plan")));
});

test("first customers and any customer are separate answers", () => {
  const slack = library.find((g) => g.slug === "slack")!.paths[0];
  assert.deepEqual([reach(slack, "you").short, reach(slack, "pilot").short, reach(slack).short], ["30 min", "2 hr", "3 months"]);
  const spotify = library.find((g) => g.slug === "spotify")!.paths[0];
  assert.deepEqual([reach(spotify, "pilot").long, reach(spotify).kind], ["45 minutes", "closed"]);
});

test("work behind a login is never the agent's", () => {
  const d = draft();
  d.steps = [
    { ...d.steps[0], owner: "agent", title: "Create the production OAuth app", why: undefined },
    { ...d.steps[0], owner: "agent", title: "Save credentials securely", why: undefined },
    { ...d.steps[0], owner: "agent", title: "Draft a reason for each scope", why: undefined },
  ];
  const { guide } = settle(d, { pages: PAGES, probes: [], today: "2026-12-07" });
  assert.deepEqual(guide.steps.map((s) => s.owner), ["you", "you", "agent"]);
  assert.ok(guide.steps[0].why);
});

test("an agent is never handed a secret", () => {
  const d = draft();
  d.steps = [{ ...d.steps[0], owner: "agent", title: "Build the sign-in flow", how: "Hand the agent the client ID and client secret." }, d.steps[1]];
  const { guide } = settle(d, { pages: PAGES, probes: [], today: "2026-12-07" });
  assert.match(guide.steps[0].how, /environment variable/);
  for (const g of library) for (const s of g.steps) if (s.owner === "agent") assert.doesNotMatch(s.how, /(hand|give|paste)[^.]*secret/i, g.slug);
});

test("docs hosted under the provider's name are the provider's", () => {
  assert.ok(isOwnDocs("https://pipedrive.readme.io/docs/x", "pipedrive.com"));
  assert.ok(isOwnDocs("https://docs-acme.gitbook.io/x", "acme.test"));
  assert.ok(!isOwnDocs("https://pipedrive-tips.readme.io/x", "pipedrive.com"));
  assert.ok(!isOwnDocs("https://pipedrive.medium.com/x", "pipedrive.com"));
});

test("a real line cited to the wrong page is moved to the right one", () => {
  const moved = checkFact(fact({ anchor: "You get a client ID immediately" }), ctx);
  assert.equal(moved.status, "official");
  assert.equal(moved.url, "https://docs.acme.test/oauth");
  const blog = checkFact(fact({ anchor: "In the end it took us three weeks" }), ctx);
  assert.equal(blog.status, "third_party", "moving it does not make it official");
});

test("notes on a draft are about things a program can see", () => {
  const { guide } = settle(draft(), { pages: PAGES, probes: [], today: "2026-12-07" });
  const own = ["acme.test"];
  const notes = notesOn({ ...guide, headline: "A great app to have.", kit: [{ label: "Token", body: "POST https://acme.test/token" }] }, PAGES, own);
  for (const part of [/^f3 could not/, /how long/, /no step belongs to the provider/, /"Token" is an API call/, /only 2 steps/]) {
    assert.ok(notes.some((n) => part.test(n)), String(part));
  }
  const unread = notesOn({ ...guide, facts: guide.facts.filter((f) => f.id === "f1") }, PAGES, own);
  assert.ok(unread.some((n) => n.includes("docs.acme.test/review")), "a page about review that nothing rests on");
  assert.ok(!unread.some((n) => n.includes("medium.com")));
});

test("a headline cannot borrow a number", () => {
  const ctx = { pages: PAGES, probes: [], today: "2026-12-07" };
  const { guide, adjustments } = settle({ ...draft(), headline: "Five customers today for free. Review takes up to 5 business days." }, ctx);
  assert.equal(guide.headline, "Review takes up to 5 business days.");
  assert.ok(adjustments.some((a) => a.includes("Five customers")));
  assert.match(settle({ ...draft(), headline: "Seven thousand users on day one." }, ctx).guide.headline, /^First customers: /);
  for (const g of library) assert.deepEqual(claimsOfSize(g.headline).filter((c) => !sizes(g).has(c.n)), [], g.slug);
});

test("the same line is only counted once", () => {
  const d = draft();
  const copy = { ...d.facts[0], id: "copy" };
  const { guide } = settle({ ...d, facts: [...d.facts, copy], trapFacts: [d.facts[0].id, "copy"] }, { pages: PAGES, probes: [], today: "2026-12-07" });
  assert.equal(guide.facts.length, d.facts.length);
  assert.deepEqual(guide.trapFacts, [d.facts[0].id]);
});

test("submitting is yours, and their review is a step of its own", () => {
  const d = draft();
  const steps = [{ title: "Submit for review", stage: "everyone" as const, owner: "provider" as const, how: "Select Submit for review in the sidebar.", done: "Submitted.", facts: [] }];
  const { guide } = settle({ ...d, steps }, { pages: PAGES, probes: [], today: "2026-12-07" });
  assert.deepEqual(guide.steps.map((s) => s.owner), ["you", "provider"]);
  const whole = withFinish({ ...guide, slug: "acme", composioManaged: null, origin: "agent", createdOn: "2026-12-07" } as never);
  assert.equal(whole.steps[0].owner, "agent", "there is always something to hand over");
});

test("a draft that has you build what Composio does is sent back", () => {
  const { guide } = settle(draft(), { pages: PAGES, probes: [], today: "2026-12-07" });
  const said = (title: string) => notesOn({ ...guide, steps: [{ ...guide.steps[0], title }] }, [], []).some((n) => n.includes("Composio does"));
  for (const t of ["Implement OAuth and token refresh on your backend", "Store credentials in environment variables", "Build the authorization code flow"]) assert.ok(said(t), t);
  for (const t of ["Register OAuth permission scopes", "Generate a client secret", "Add your redirect URL and copy credentials"]) assert.ok(!said(t), t);
});

test("a listing is not a gate unless a page says so", () => {
  const { guide } = settle(draft(), { pages: PAGES, probes: [], today: "2026-12-07" });
  const path = guide.paths[0];
  const open = { ...path.stages[1], waitBasis: "none" as const, reach: "open" as const, limit: undefined };
  const last = { ...path.stages[2], waitBasis: "published" as const, waitDays: 7, summary: "Get listed in the app directory." };
  const said = (pilot: typeof open) => notesOn({ ...guide, paths: [{ ...path, stages: [path.stages[0], pilot, last] }] }, [], []).some((n) => n.includes("wait for a listing"));
  assert.ok(said(open));
  assert.ok(!said({ ...open, limit: "10 workspaces" } as never), "a cap before listing is a real gate");
});

test("the line that says who can connect is put in front of the model", () => {
  const url = "https://docs.acme.test/share";
  const line = "This will allow users from any Acme workspace to authorize the app if they are given the authorization URL.";
  const page = { url, text: `Rate limits apply to all requests.\nYou can change the name of any user.\nIf your app is for many users, select Any workspace. ${line}\nConnect your editor to our docs.` };
  assert.equal(doors([page])[0].line, line);
  assert.equal(doors([{ url, text: "Nothing to see. Read about scopes." }]).length, 0);

  const { guide } = settle(draft(), { pages: PAGES, probes: [], today: "2026-12-07" });
  const path = guide.paths[0];
  const gated = { ...path.stages[1], waitBasis: "published" as const, waitDays: 7 };
  const free = { ...path.stages[1], waitBasis: "none" as const, reach: "open" as const, limit: undefined };
  const said = (a: object, b: object) => notesOn({ ...guide, paths: [{ ...path, stages: [path.stages[0], a, b] as never }] }, [page], []).some((n) => n.includes(line));
  assert.ok(said(gated, gated));
  assert.ok(!said(free, free), "nobody is waiting, so there is nothing to ask");
});

test("a headline does not deny the review it names", () => {
  const { guide } = settle({ ...draft(), headline: "Your own workspace needs no approval. Customers wait for a directory check, with a review after it.", facts: draft().facts.slice(0, 0) } as never, { pages: PAGES, probes: [], today: "2026-12-07" });
  assert.doesNotMatch(guide.headline, /mention no review/);
});

test("the Markdown for a choice has only what that choice needs", () => {
  const g = withFinish(library.find((x) => x.slug === "gmail")!);
  const all = toMarkdown(g);
  const some = toMarkdown(g, undefined, { path: "send", until: "pilot" });
  assert.match(all, /Path: Read or manage the inbox/);
  assert.doesNotMatch(some, /Path: Read or manage the inbox|security assessment by an approved|Record the video/);
  assert.match(some, /Publish to In production/);
  assert.doesNotMatch(some, /privacy policy on that same domain/, "the review asks for that, not your first customers");
  assert.equal(toMarkdown(g, undefined, { path: "nope" }), all, "a path it does not know is ignored");
});

test("an app is not called after its API", () => {
  const named = (name: string) => (tidyWritten({ guide: { ...draft(), name } }) as { guide: { name: string } }).guide.name;
  assert.deepEqual(["Dropbox API", "Acme REST API", "API Gateway", "Notion"].map(named), ["Dropbox", "Acme", "API Gateway", "Notion"]);
});
