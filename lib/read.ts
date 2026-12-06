import { lookup } from "node:dns/promises";
import { parse, HTMLElement, NodeType, type Node } from "node-html-parser";
import { cleanHost, isPrivateAddress } from "./probe";
import type { Page } from "./verify";

/**
 * Opens a web page and keeps two things: the words, exactly as written, so facts can be
 * checked against them later, and the links, so the agent can find its way around.
 */

export type Link = { url: string; text: string };
export type Opened = Page & { links: Link[] };
export type ReadResult = { ok: true; page: Opened } | { ok: false; url: string; why: string };

const AGENT = "Mozilla/5.0 (compatible; Clearance/0.1; reads public developer docs)";
const TIMEOUT = 12_000;
const MAX_BYTES = 4_000_000;
const MAX_HOPS = 5;
const INLINE = new Set(["A", "B", "STRONG", "EM", "I", "U", "CODE", "SPAN", "SMALL", "SUP", "SUB", "MARK", "ABBR", "KBD", "FONT", "S"]);
const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "TEMPLATE", "IFRAME", "HEAD"]);
const CHROME = new Set(["NAV", "HEADER", "FOOTER", "ASIDE"]);

async function publicHttps(raw: string) {
  const u = new URL(raw);
  if (u.protocol === "http:") u.protocol = "https:";
  if (u.protocol !== "https:" || !cleanHost(u.href)) throw new Error("not a public web address");
  const found = await lookup(u.hostname, { all: true }).catch(() => []);
  if (!found.length) throw new Error("no such site");
  if (found.some((a) => isPrivateAddress(a.address))) throw new Error("not a public web address");
  return u;
}

async function get(raw: string, signal: AbortSignal) {
  let url = await publicHttps(raw);
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    const res = await fetch(url, {
      redirect: "manual", // each hop is checked again before we follow it
      headers: { "user-agent": AGENT, accept: "text/html,text/markdown,text/plain;q=0.9" },
      signal,
    });
    const next = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && next) {
      await res.body?.cancel();
      url = await publicHttps(new URL(next, url).href);
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`answered ${res.status}`);
    }
    const type = res.headers.get("content-type") ?? "";
    if (!/text\/|json|xml/i.test(type)) {
      await res.body?.cancel();
      throw new Error("not a text page");
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += c.length;
      if (size > MAX_BYTES) throw new Error("too large");
      chunks.push(c);
    }
    return { url: url.href, type, body: Buffer.concat(chunks).toString("utf8") };
  }
  throw new Error("too many redirects");
}

function words(node: Node, skipChrome: boolean): string {
  if (node.nodeType === NodeType.TEXT_NODE) return node.text;
  if (!(node instanceof HTMLElement)) return "";
  const tag = node.tagName ?? "";
  if (SKIP.has(tag) || (skipChrome && CHROME.has(tag))) return "";
  const inner = node.childNodes.map((c) => words(c, skipChrome)).join("");
  if (tag === "BR") return "\n";
  if (INLINE.has(tag)) return inner;
  return tag === "TD" || tag === "TH" ? `${inner} \t` : `\n${inner}\n`;
}

const tidy = (s: string) => s.replace(/[  ]+/g, " ").replace(/\s*\n\s*/g, "\n").replace(/\n{2,}/g, "\n").trim();

export function fromHtml(html: string, url: string): Opened {
  const root = parse(html, { comment: false });
  const title = tidy(root.querySelector("title")?.text ?? "") || undefined;
  const base = root.querySelector("base")?.getAttribute("href");
  const from = base ? new URL(base, url).href : url;
  const body = root.querySelector("body") ?? root;
  const main = root.querySelector("main") ?? root.querySelector("article") ?? root.querySelector('[role="main"]');
  let text = tidy(words(main ?? body, true));
  if (text.length < 400) text = tidy(words(body, false));
  return { url, title, text, links: links(root.querySelectorAll("a[href]").map((a) => ({ href: a.getAttribute("href")!, text: tidy(a.text) })), from) };
}

export function fromText(text: string, url: string): Opened {
  const found = [...text.matchAll(/\[([^\]]{1,140})\]\(([^)\s]+)[^)]*\)/g)].map((m) => ({ href: m[2], text: m[1] }));
  return { url, title: text.match(/^(?:title:|#)\s*(.+)$/im)?.[1]?.slice(0, 120), text: text.trim(), links: links(found, url) };
}

function links(found: { href: string; text: string }[], base: string): Link[] {
  const out = new Map<string, Link>();
  for (const l of found) {
    try {
      const u = new URL(l.href, base);
      u.hash = "";
      if (!/^https?:$/.test(u.protocol) || /\.(png|jpe?g|gif|svg|webp|css|js|zip|pdf|mp4|ico|woff2?)$/i.test(u.pathname)) continue;
      u.protocol = "https:";
      const prev = out.get(u.href);
      if (!prev || prev.text.length < l.text.length) out.set(u.href, { url: u.href, text: l.text.replace(/\s+/g, " ").slice(0, 110) });
    } catch {
      // not a URL
    }
  }
  return [...out.values()];
}

/** Reads a page. If it loads but is empty without JavaScript, asks a public reader to render it. */
export async function readPage(raw: string, outer: AbortSignal): Promise<ReadResult> {
  try {
    const signal = AbortSignal.any([outer, AbortSignal.timeout(TIMEOUT)]);
    const got = await get(raw, signal);
    const looksHtml = /html/i.test(got.type) || /^\s*<(!doctype|html)/i.test(got.body);
    const page = looksHtml ? fromHtml(got.body, got.url) : fromText(got.body, got.url);
    if (page.text.length >= 400) return { ok: true, page };

    const res = await fetch(`https://r.jina.ai/${got.url}`, { signal: AbortSignal.any([outer, AbortSignal.timeout(20_000)]) });
    if (res.ok) {
      const rendered = fromText((await res.text()).slice(0, MAX_BYTES), got.url);
      if (rendered.text.length >= 400) return { ok: true, page: { ...rendered, title: page.title ?? rendered.title, links: [...page.links, ...rendered.links] } };
    }
    return { ok: false, url: raw, why: "empty without JavaScript" };
  } catch (e) {
    if (outer.aborted) throw e;
    const err = e as Error;
    return { ok: false, url: raw, why: /timeout/i.test(err.name) ? "took too long" : err.message === "fetch failed" ? "did not answer" : err.message };
  }
}

const WANTED =
  /oauth|app[-_ ]?(review|approval|verif|submi|regist|creat|listing|manage|publish)|register|review|verif|approv|publish|marketplace|app[-_ ]?store|partner|certif|go[-_ ]?live|production|sandbox|rate[-_ ]?limit|limits?\b|quota|scope|permission|token|pricing|plans|developer|getting[-_ ]?started|authenti|authoriz|mcp|unlisted|(private|public|creating?)[-_ a-z]{0,16}app|distribution|requirements/i;
const NOISE = /^https:\/\/(www\.)?(chatgpt\.com|claude\.ai|perplexity\.ai|x\.com|twitter\.com|facebook\.com|linkedin\.com)\/|\/(blog|news|careers|jobs|legal|press|events|customers|login|signin|signup|contact|community\/user)(\/|$)|[?&](utm_|share=)|\/(de|fr|es|ja|pt|it|ko|zh|nl|pl|tr|ru)(-[a-z]{2})?\//i;

/** Puts the links most likely to answer our questions first, so a small model has less to read. */
export function rankLinks(pages: Opened[], seen: (url: string) => boolean, home: string, limit = 130, atLeast = 3): Link[] {
  const best = new Map<string, { link: Link; score: number }>();
  for (const p of pages) {
    for (const link of p.links) {
      if (seen(link.url)) continue;
      const hay = `${link.url} ${link.text}`;
      let score = (hay.match(new RegExp(WANTED.source, "gi")) ?? []).length * 2;
      const host = new URL(link.url).hostname;
      if (host === home || host.endsWith(`.${home}`)) score += 2;
      if (/^(developers?|docs?|api|dev|help|support|partners?)\./.test(host)) score += 1;
      if (NOISE.test(link.url)) score -= 4;
      if (score >= atLeast && score > (best.get(link.url)?.score ?? 0)) best.set(link.url, { link, score });
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.link);
}

/** Long pages are cut to the opening and the parts near words we care about. Checking still uses the whole page. */
export function excerpt(text: string, budget: number) {
  if (text.length <= budget) return text;
  const lines = text.split("\n");
  const keep = new Set<number>();
  let size = 0;
  const add = (i: number) => {
    if (i < 0 || i >= lines.length || keep.has(i) || size + lines[i].length > budget) return;
    keep.add(i);
    size += lines[i].length + 1;
  };
  for (let i = 0; i < lines.length && size < budget * 0.2; i++) add(i);
  const TIMES = /\b\d+\s*(business |working )?(minute|hour|day|week|month|user|install|workspace|customer|account|connection|request)s?\b/i;
  lines.forEach((l, i) => TIMES.test(l) && [i, i - 1, i + 1].forEach(add));
  lines.forEach((l, i) => WANTED.test(l) && [i, i + 1].forEach(add));
  return [...keep].sort((a, b) => a - b).map((i, n, all) => (n && all[n - 1] !== i - 1 ? `[...]\n${lines[i]}` : lines[i])).join("\n");
}
