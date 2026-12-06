import assert from "node:assert/strict";
import { test } from "node:test";
import { excerpt, fromHtml, fromText, rankLinks, readPage } from "../lib/read";
import { normalise } from "../lib/verify";

const HTML = `<!doctype html><html><head><title>App review | Acme</title><script>var x="Review takes 1 day"</script></head><body>
<nav><a href="/pricing">Developer pricing</a><a href="/blog/oauth">Blog</a></nav>
<main><h1>App review</h1><p>Review takes <strong>up to 5</strong> business&nbsp;days.</p><p>${"Filler sentence about nothing. ".repeat(20)}</p>
<table><tr><th>Connections</th><td>5</td><td>50</td></tr></table>
<a href="scopes#read">Scopes</a> <a href="mailto:a@b.c">Mail</a> <a href="/logo.png">Logo</a></main><footer>Cookies</footer></body></html>`;

test("text reads the way a person would copy it", () => {
  const p = fromHtml(HTML, "https://docs.acme.test/guides/review");
  assert.equal(p.title, "App review | Acme");
  const t = normalise(p.text);
  assert.ok(t.includes("review takes up to 5 business days."), "inline tags do not split words");
  assert.ok(t.includes("connections 5 50"), "table cells stay apart");
  assert.ok(!t.includes("review takes 1 day"), "scripts are not text");
  assert.ok(!t.includes("cookies"), "page furniture is left out");
  assert.deepEqual(p.links.map((l) => l.url), ["https://docs.acme.test/pricing", "https://docs.acme.test/blog/oauth", "https://docs.acme.test/guides/scopes"]);
});

test("markdown pages keep their links", () => {
  const p = fromText("# Docs\n- [Publish your app](https://docs.acme.test/publish.md): how review works", "https://docs.acme.test/llms.txt");
  assert.equal(p.title, "Docs");
  assert.equal(p.links[0].url, "https://docs.acme.test/publish.md");
});

test("useful links come first and noise is dropped", () => {
  const page = { url: "https://acme.test", text: "", links: [
    { url: "https://acme.test/about", text: "About" },
    { url: "https://acme.test/blog/oauth-review", text: "How we review OAuth" },
    { url: "https://developers.acme.test/app-review", text: "App review requirements" },
    { url: "https://developers.acme.test/oauth", text: "Register an OAuth app" },
  ] };
  const got = rankLinks([page], (u) => u.endsWith("/oauth"), "acme.test").map((l) => l.url);
  assert.equal(got[0], "https://developers.acme.test/app-review");
  assert.ok(!got.includes("https://acme.test/about"));
  assert.ok(!got.includes("https://developers.acme.test/oauth"), "already opened");
});

test("a long page keeps its opening and the lines with limits in them", () => {
  const lines = Array.from({ length: 900 }, (_, i) => `Line ${i} of ordinary prose that says very little.`);
  lines[700] = "Unverified apps are limited to 25 users.";
  const cut = excerpt(lines.join("\n"), 4000);
  assert.ok(cut.length < 4600);
  assert.match(cut, /^Line 0/);
  assert.match(cut, /limited to 25 users/);
  assert.match(cut, /\[\.\.\.\]/);
});

test("refuses addresses that are not public web pages", async () => {
  const s = new AbortController().signal;
  for (const u of ["http://localhost:3000", "https://127.0.0.1/", "file:///etc/passwd", "https://169.254.169.254/latest"]) {
    const r = await readPage(u, s);
    assert.equal(r.ok, false, u);
  }
});
