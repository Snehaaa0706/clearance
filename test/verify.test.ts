import assert from "node:assert/strict";
import { test } from "node:test";
import { library } from "../lib/library";
import { cleanHost, isPrivateAddress } from "../lib/probe";
import { band, formatWork } from "../lib/time";
import { bareName, composioStatus, findInLibrary, queue } from "../lib/catalog";
import { checkFact, deepLink, normalise, settle } from "../lib/verify";
import { draft, PAGES, PROBES } from "./fixtures";

const ctx = { pages: PAGES, probes: PROBES, officialDomains: ["docs.acme.test"], ownDomain: "acme.test", today: "2026-12-07" };
const fact = (o: object) => ({ id: "f1", claim: "A claim about limits", from: "page" as const, url: "https://docs.acme.test/review", ...o });

test("a fact is confirmed only when its words are on the page we opened", () => {
  assert.equal(checkFact(fact({ anchor: "Review takes up to 5 business days" }), ctx).status, "official");
  assert.equal(checkFact(fact({ anchor: "Review takes up to 2 business days" }), ctx).status, "unconfirmed");
  assert.equal(checkFact(fact({ anchor: "Review takes up to 5 business days", url: "https://docs.acme.test/other" }), ctx).status, "unconfirmed");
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

test("ratings come from the stages", () => {
  const b = (slug: string) => library.find((g) => g.slug === slug)!.paths.map(band);
  assert.deepEqual(b("gmail"), ["days", "weeks"]);
  assert.deepEqual(b("spotify"), ["closed"]);
  assert.deepEqual(b("xero"), ["unpublished"]);
  assert.deepEqual(b("github"), ["today", "today"]);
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
