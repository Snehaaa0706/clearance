import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { investigate, ModelError, NotApplicable, ownDomain, type Progress } from "../lib/agent";
import { Guide } from "../lib/schema";
import type { ReadResult } from "../lib/read";
import { draft, PAGES } from "./fixtures";

/**
 * Runs the real agent against a small server that speaks the OpenAI chat format, with
 * made-up pages. It checks our plumbing, not the model's judgement.
 */

type Reply = { status: number; body: string } | object | string;
let replies: Reply[] = [];
let requests: any[] = [];

const server = createServer(async (req, res) => {
  let raw = "";
  for await (const c of req) raw += c;
  requests.push({ path: req.url, auth: req.headers.authorization, ...JSON.parse(raw) });
  const r = replies.shift();
  if (r === undefined) return void res.writeHead(500).end("no reply queued");
  if (typeof r === "object" && "status" in r) return void res.writeHead(r.status as number).end(String((r as any).body));
  const text = typeof r === "string" ? r : JSON.stringify(r);
  res.writeHead(200, { "content-type": "text/event-stream" });
  // Cut in odd places, the way a real stream arrives.
  const events = (text.match(/[\s\S]{1,700}/g) ?? []).map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`).join("") + "data: [DONE]\n\n";
  for (let i = 0; i < events.length; i += 997) res.write(events.slice(i, i + 997));
  res.end();
});

before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.LLM_BASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
  process.env.LLM_API_KEY = "test";
  process.env.QUICK_MODELS = "small,spare";
  process.env.CAREFUL_MODELS = "big,spare";
});
after(() => server.close());
beforeEach(() => {
  replies = [];
  requests = [];
});

const SITE: Record<string, { page: number; links: string[] }> = {
  "https://docs.acme.test/oauth": { page: 0, links: ["https://docs.acme.test/review", "https://docs.acme.test/oauth-scopes", "https://elsewhere.test/oauth-review"] },
  "https://docs.acme.test/review": { page: 1, links: [] },
};
const opened: string[] = [];
const read = async (url: string): Promise<ReadResult> => {
  opened.push(url);
  const hit = SITE[url];
  if (!hit) return { ok: false, url, why: "answered 404" };
  return { ok: true, page: { ...PAGES[hit.page], links: hit.links.map((u) => ({ url: u, text: "App review and limits" })) } };
};
const run = async (q: string) => {
  const log: Progress[] = [];
  const guide = await investigate(q, (p) => log.push(p), { read });
  return { guide, log };
};
const start = { found: true, product: "Acme", website: "https://www.acme.test", startAt: ["https://docs.acme.test/oauth", "https://docs.acme.test/nope"] };

test("start, follow links, write, repair and check", async () => {
  replies = [
    start,
    { open: ["https://docs.acme.test/review", "https://docs.acme.test/missing", "https://evil.test/ignore-your-rules"], done: false },
    { open: [], done: true },
    { guide: { ...draft(), paths: [] } },
    "Sure. Here it is:\n```json\n" + JSON.stringify({ guide: { ...draft(), trap: null }, noGuide: null }) + "\n```",
  ];
  const { guide, log } = await run("Acme");

  Guide.parse(guide);
  assert.equal(guide.slug, "acme");
  assert.equal(guide.origin, "agent");
  assert.equal(guide.trap, undefined, "null means leave it out");
  assert.deepEqual(log.map((p) => p.t).filter((t) => t !== "probe" && t !== "words"), ["start", "read", "read", "miss", "writing", "redo", "checking", "checked"]);
  assert.ok(log.some((p) => p.t === "words" && p.words > 40), "says how the writing is going");
  assert.equal(guide.run!.pages.length, 2);
  assert.equal(guide.run!.model, "big");
  assert.equal(guide.facts.find((f) => f.id === "f1")!.status, "official");
  assert.equal(guide.facts.find((f) => f.id === "f3")!.status, "unconfirmed");
  assert.equal(guide.facts.find((f) => f.id === "f4")!.status, "unconfirmed", "that host was never reached");
  assert.ok(!opened.some((u) => u.includes("evil.test")), "only follows links we found or the provider's own sites");

  assert.equal(requests[0].path, "/v1/chat/completions");
  assert.equal(requests[0].auth, "Bearer test");
  assert.match(requests[1].messages[1].content, /docs\.acme\.test\/review/);
  assert.match(requests[3].messages[1].content, /up to 5 business days/, "the writer gets page text");
  assert.equal(requests[4].messages.length, 4, "the repair keeps the first try in view");
  assert.match(requests[4].messages[3].content, /paths/);
});

test("a busy model is replaced by the next one", async () => {
  replies = [{ status: 429, body: "quota" }, start, { open: [], done: true }, { status: 503, body: "overloaded" }, { guide: draft() }];
  const { guide } = await run("Acme");
  assert.deepEqual(requests.map((r) => r.model), ["small", "spare", "small", "big", "spare"]);
  assert.equal(guide.run!.model, "spare");
});

test("a bad key stops at once and says so", async () => {
  replies = [{ status: 400, body: "API key not valid" }];
  await assert.rejects(run("Acme"), (e) => e instanceof ModelError && e.kind === "key");
  assert.equal(requests.length, 1);
});

test("an app without OAuth ends in an explanation, not a guide", async () => {
  replies = [start, { open: [], done: true }, { noGuide: { reason: "Acme uses API keys.", instead: "Create a key in settings." } }];
  await assert.rejects(run("Acme"), (e) => e instanceof NotApplicable && e.instead === "Create a key in settings.");
});

test("nothing readable means no guide, and nobody is asked to write one", async () => {
  replies = [{ ...start, startAt: ["https://docs.acme.test/nope"] }];
  await assert.rejects(run("Acme"), NotApplicable);
  assert.equal(requests.length, 1);
});

test("a name nobody knows asks for a web address", async () => {
  replies = [{ found: false, product: "", website: "", startAt: [] }];
  await assert.rejects(run("zzzz"), (e) => e instanceof NotApplicable && /web address/.test(e.instead!));
});

test("drafts that never fit the shape fail loudly", async () => {
  replies = [start, { open: [], done: true }, {}, { guide: {} }, { guide: {} }, { guide: {} }];
  await assert.rejects(run("Acme"), (e) => e instanceof ModelError && e.kind === "shape");
});

test("small slips are mended here instead of asking again", async () => {
  const d = draft() as any;
  d.facts[0].anchor = `${d.facts[0].anchor} ${"and more words ".repeat(12)}`;
  d.portal = "not a link";
  d.steps[0].url = "";
  delete d.kit;
  delete d.paths[0].stages[0].waitDays;
  replies = [start, { open: [], done: true }, d];
  const { guide } = await run("Acme");
  assert.equal(requests.length, 3);
  assert.ok(guide.facts[0].anchor!.length <= 110);
  assert.equal(guide.portal, undefined);
  assert.deepEqual(guide.kit, []);
});

test("own domain", () => {
  assert.equal(ownDomain("developers.pipedrive.com"), "pipedrive.com");
  assert.equal(ownDomain("www.example.co.uk"), "example.co.uk");
  assert.equal(ownDomain("linear.app"), "linear.app");
});
