import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { GET as guides } from "../app/api/guides/route";
import { GET as guide } from "../app/api/guides/[slug]/route";
import { GET as markdown } from "../app/g/[slug]/guide.md/route";

/** Runs the file people download against the real API routes. Only the live research is acted out. */

let posts = 0;
let site = "";
const server = createServer(async (req, res) => {
  const url = new URL(req.url!, site);
  const slug = { params: Promise.resolve({ slug: url.pathname.split("/").find((x, i, a) => a[i - 1] === "guides" || a[i - 1] === "g") ?? "" }) };
  if (url.pathname === "/api/investigate") {
    if (req.method === "POST") {
      posts++;
      res.writeHead(200, { "content-type": "application/x-ndjson" });
      res.write(`${JSON.stringify({ t: "start", product: "Acme\u001b[2J", site: "https://acme.test" })}\n\n`);
      return void setTimeout(() => res.destroy(), 50); // the line drops halfway
    }
    return void res.end(JSON.stringify({ state: "done", slug: "spotify" }));
  }
  const r = url.pathname === "/api/guides" ? await guides(new Request(url)) : url.pathname.endsWith("guide.md") ? await markdown(new Request(url), slug) : await guide(new Request(url), slug);
  res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text());
});
before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  site = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => void (server.closeAllConnections(), server.close()));
beforeEach(() => void (posts = 0));

const run = (...args: string[]) =>
  new Promise<{ code: number; out: string; err: string }>((done) => {
    const env = { PATH: process.env.PATH, CLEARANCE_URL: site } as unknown as NodeJS.ProcessEnv;
    const child = execFile(process.execPath, ["public/clearance.mjs", ...args], { env }, (e, out, err) => done({ code: e ? Number(e.code) : 0, out, err }));
    child.stdin?.end();
  });

test("the terminal gives the same answer as the page", async () => {
  const { code, out } = await run("gmail", "--for", "first");
  assert.equal(code, 0);
  assert.match(out, /Up to 1\.5 hr\s+until your first customers can connect/);
  assert.match(out, / 7  AGENT  Ration the 100 users/);
  assert.doesNotMatch(out, /Record|privacy policy/, "what only the review needs is left out");
  assert.doesNotMatch(out, /\u001b/, "no colour codes in a pipe");
  assert.match((await run("gmail.com", "--job", "read")).out, /Roughly 8 weeks/);
  assert.match((await run("spotify")).out, /Closed to most teams\s+unless you meet their bar/);
});

test("one step comes with what to paste", async () => {
  const { out } = await run("gmail", "5", "--for", "first");
  assert.match(out, /step 5 of 7, YOU/);
  assert.match(out, /Redirect URI\s+https:\/\/backend\.composio\.dev\/api\/v3\/toolkits\/auth\/callback\n/);
  assert.match(out, /Scopes\s+https:\/\/www\.googleapis\.com\/auth\/gmail\.send\n/);
  assert.match(out, /Next\s+node clearance\.mjs gmail 6 --for first/);
  assert.equal((await run("gmail", "40")).code, 2);
});

test("Markdown, JSON, the list and the drafts", async () => {
  const md = await run("gmail", "--md", "--job", "send", "--for", "first");
  assert.match(md.out, /^# Gmail/);
  assert.doesNotMatch(md.out, /Path: Read or manage/);
  assert.match((await run("gmail", "--md")).out, /Path: Read or manage/, "without a choice you get all of it");
  const slack = JSON.parse((await run("slack", "--json")).out);
  assert.equal(slack.answers[slack.paths[0].key].pilot.time, "up to 2 hr");
  const list = await run("list");
  for (const name of ["gmail", "xero", "docusign"]) assert.ok(list.out.includes(`\n  ${name}\n`), name);
  assert.match((await run("slack", "--paste")).out, /backend\.composio\.dev/);
});

test("a mistake says what to write, and ends with 2", async () => {
  const bad = async (...a: string[]) => {
    const r = await run(...a);
    assert.equal(r.code, 2, a.join(" "));
    assert.equal(r.out, "");
    return r.err;
  };
  assert.match(await bad("gmail", "--for", "everybody"), /you, first or any/);
  assert.match(await bad("gmail", "--job", "dance"), /--job read/);
  assert.match(await bad("gmail", "--fro", "you"), /--help/);
});

test("an unknown app does not start research on its own", async () => {
  const r = await run("acme.test");
  assert.equal(r.code, 1);
  assert.match(r.err, /Add --live/);
  assert.equal(posts, 0);
});

test("live research survives a dropped line and keeps stdout clean", async () => {
  const r = await run("acme.test", "--live", "--json");
  assert.equal(r.code, 0);
  assert.equal(posts, 1);
  assert.equal(JSON.parse(r.out).slug, "spotify");
  assert.match(r.err, /Looking into Acme\[2J, acme\.test/);
  assert.doesNotMatch(r.err, /\u001b/, "text from a web page cannot control the terminal");
});

test("a site that is down is not a crash", async () => {
  const keep = site;
  site = "http://127.0.0.1:1";
  const r = await run("gmail");
  site = keep;
  assert.equal(r.code, 1);
  assert.match(r.err, /Could not reach/);
});
