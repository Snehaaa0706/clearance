#!/usr/bin/env node
/**
 * Clearance in the terminal. One file, no packages to install, Node 20 or newer.
 *
 *   node clearance.mjs gmail --for first
 *
 * It sends the app name you type to the site below and prints what comes back. It reads no
 * files and no keys. Guides go to stdout and everything else to stderr, so you can pipe it.
 */
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";

const SITE = (process.env.CLEARANCE_URL || "https://clearance-two-sand.vercel.app").replace(/\/+$/, "");
const ME = "node clearance.mjs";

const HELP = `How long until your OAuth app is ready for real users, and what to do next.

  ${ME} list             every guide, with times
  ${ME} gmail            the answer and the steps
  ${ME} gmail 4          one step in full, with what to paste
  ${ME} notion           no guide yet? An agent can write one

Options
  --for <who>    who has to connect: you, first (a few customers) or any. Default: any
  --job <name>   what your agent does there. The guide lists the names
  --paste        the drafts to paste into the provider's forms
  --md           the guide as Markdown, for a file or a coding agent
  --json         everything we have
  --live         start live research without asking. It usually takes one to four minutes
  --again        research it again, even if there is a guide
  --help

It ends with 0 if you got a guide, 1 if there is none or something failed, and 2 if it did not understand you.`;

const STAGES = ["you", "pilot", "everyone"];
const LABEL = { you: "Your own account", pilot: "First customers", everyone: "Any customer" };
const UNTIL = { you: "until it works on your own account", pilot: "until your first customers can connect", everyone: "until any customer can connect" };
const FOR = { you: "you", first: "pilot", pilot: "pilot", any: "everyone", everyone: "everyone" };
const FLAG = { you: "you", pilot: "first", everyone: "any" };

const colour = (stream) => (process.env.NO_COLOR ? false : process.env.FORCE_COLOR ? true : Boolean(stream.isTTY));
const paint = (on) => (code) => (s) => (on ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const out = paint(colour(process.stdout));
const [bold, dim, sign, blue] = [out("1"), out("2"), out("1;30;43"), out("34")];
const note = paint(colour(process.stderr))("2");

class Stop extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

/** Some of this text began on someone else's web page. It does not get to control your terminal. */
const clean = (v) =>
  typeof v === "string" ? v.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "") : Array.isArray(v) ? v.map(clean) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)])) : v;

const say = (s = "") => process.stdout.write(s + "\n");
const tell = (s = "") => process.stderr.write(s + "\n");
const WIDTH = Math.max(50, Math.min(process.stdout.columns || 88, 96));

/** Wraps at words. An address is never cut, so you can still click or copy it. */
function wrap(text, indent = 0) {
  const lines = [""];
  for (const word of text.split(/\s+/)) {
    const last = lines.at(-1);
    if (last && last.length + word.length + 1 > WIDTH - indent) lines.push(word);
    else lines[lines.length - 1] = last ? `${last} ${word}` : word;
  }
  return lines.join("\n" + " ".repeat(indent));
}
const field = (label, text) => text && say(`  ${dim(label.padEnd(15))}${wrap(text, 17)}`);

async function get(path, init) {
  try {
    return await fetch(SITE + path, { signal: AbortSignal.timeout(30_000), ...init });
  } catch (e) {
    throw new Stop(`Could not reach ${SITE} (${e.cause?.code ?? e.name}). Check your connection and try again.`);
  }
}
async function json(path) {
  const res = await get(path);
  if (res.status === 404) return null;
  if (!res.ok) throw new Stop(`${SITE} answered ${res.status}. Try again in a minute.`);
  return clean(await res.json());
}

/* Live research */

const short = (url) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
function progress(p) {
  if (p.t === "start") return `Looking into ${p.product}, ${short(p.site)}`;
  if (p.t === "read") return `Read ${short(p.url)}`;
  if (p.t === "miss") return `Could not open ${short(p.url)}: ${p.why}`;
  if (p.t === "probe") return `Tested ${p.tried} addresses for OAuth servers, found ${p.found.length}`;
  if (p.t === "writing") return `Writing from ${p.pages} pages. This takes a minute or two`;
  if (p.t === "redo") return p.why === "busy" ? `${p.model} is busy, asking another model` : "Asking for the missing parts";
  if (p.t === "checking") return "Checking each fact against the page it came from";
  if (p.t === "ready") return `First version: ${SITE}/g/${p.slug}. Waiting for the second draft`;
  if (p.t === "review") return `Sent it back with ${p.notes.length} ${p.notes.length === 1 ? "note" : "notes"}`;
  if (p.t === "checked") return `${p.confirmed} of ${p.total} facts confirmed`;
  return "";
}

/** Starts the research, or joins it if it is already running, and returns the guide's name. */
async function research(query, again) {
  const started = Date.now();
  let seen = 0;
  const show = (p) => {
    const line = progress(clean(p));
    const s = Math.round((Date.now() - started) / 1000);
    if (line) tell(note(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}  `) + line);
  };
  const end = (p) => {
    if (p.t === "done") return p.slug;
    if (p.t === "none") throw new Stop([p.reason, p.instead].filter(Boolean).map(clean).join(" "));
    if (p.t === "error") throw new Stop(clean(p.message));
  };
  process.once("SIGINT", () => {
    tell("\nStopped watching. The agent carries on, so run the same command again in a few minutes.");
    process.exit(130);
  });

  const res = await get("/api/investigate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query, again }), signal: undefined });
  if (!res.headers.get("content-type")?.includes("ndjson")) {
    const j = await res.json().catch(() => ({}));
    if (j.slug) return j.slug;
    if (!j.running) throw new Stop(clean(j.error) ?? `${SITE} answered ${res.status}.`);
    tell("Someone else asked for this one, and the agent is on it.");
  } else {
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    try {
      for (;;) {
        // The server sends something every few seconds. A quiet line is a dead one.
        let timer;
        const quiet = new Promise((_, no) => (timer = setTimeout(() => no(new Error("quiet")), 15_000)));
        const { value, done } = await Promise.race([reader.read(), quiet]).finally(() => clearTimeout(timer));
        if (done) break;
        const lines = (buffer + value).split("\n");
        buffer = lines.pop();
        for (const p of lines.filter(Boolean).map((l) => JSON.parse(l))) {
          const slug = end(p);
          if (slug) return slug;
          if (p.t === "words") continue;
          seen++;
          show(p);
        }
      }
    } catch (e) {
      if (e instanceof Stop) throw e;
      void reader.cancel().catch(() => {});
    }
  }
  // The job runs on the server. If we lost the line, ask how it is getting on.
  for (let misses = 0; misses < 5; ) {
    const run = await json(`/api/investigate?q=${encodeURIComponent(query)}`).catch(() => null);
    const slug = run && end({ t: run.state, ...run });
    if (slug) return slug;
    if (run?.state === "running") {
      run.log.slice(seen).forEach(show);
      seen = Math.max(seen, run.log.length);
      misses = 0;
    } else misses++;
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Stop("The connection dropped before it finished. Run the same command again.");
}

async function find(query, { live, again }) {
  if (!again) {
    const hit = await json(`/api/guides?q=${encodeURIComponent(query)}`);
    if (hit) return hit.slug;
    if (!live) {
      const how = "An agent can read the provider's docs and write one, usually in one to four minutes.";
      if (!process.stdin.isTTY || !process.stderr.isTTY) throw new Stop(`There is no guide for "${query}" yet. ${how} Add --live to start it, or see "${ME} list".`);
      const ask = createInterface({ input: process.stdin, output: process.stderr });
      const answer = await ask.question(`There is no guide for "${query}" yet. ${how}\nStart it? [Y/n] `);
      ask.close();
      if (/^\s*n/i.test(answer)) throw new Stop("Nothing started.");
    }
  }
  return research(query, again);
}

/* What you see */

async function list() {
  const all = await json("/api/guides");
  const wide = Math.max(...all.flatMap((g) => [g.slug.length, ...g.jobs.map((j) => j.key.length)])) + 2;
  for (const [title, checked] of [["Checked guides", true], ["Written live by the agent, not edited by a person", false]]) {
    const some = all.filter((g) => g.checked === checked);
    if (!some.length) continue;
    say(`${bold(title)}\n`);
    for (const g of some) {
      say(`  ${bold(g.slug)}`);
      for (const j of g.jobs) say(`    ${j.key.padEnd(wide)}${j.goal}\n    ${" ".repeat(wide)}${dim(`first customers: ${j.first}. Any customer: ${j.any}`)}`);
    }
    say();
  }
  say(dim(`${ME} <name> --job <job> --for you|first|any`));
}

const OWNER = (g, s) => (s.owner === "agent" ? "AGENT" : s.owner === "you" ? "YOU" : g.name.toUpperCase());
const factsOf = (g, ids) => ids.map((id) => g.facts.find((f) => f.id === id)).filter(Boolean);

function overview(g, path, until, steps, hint) {
  const a = g.answers[path.key];
  const far = STAGES.indexOf(until);
  const target = path.stages[far];
  say(`${bold(g.name)}\n${wrap(g.headline)}`);
  if (g.origin === "agent") say(dim(wrap(`Written by an agent on ${g.createdOn.slice(0, 10)} and not reviewed by a person.${g.run?.weak ? " A smaller model wrote it, so expect rough edges." : ""} Check the sources before you rely on a date.`)));
  say();
  if (g.paths.length > 1) {
    for (const p of g.paths) say(`  ${p === path ? "*" : " "} ${p === path ? bold(p.goal) : p.goal}${p === path ? "" : dim(`  --job ${p.key}`)}`);
    say();
  }
  for (const [i, k] of STAGES.entries()) say(`  ${"○◐●"[i]} ${LABEL[k].padEnd(18)}${k === until ? bold(a[k].short) : a[k].short}${k === until ? "" : dim(`  --for ${FLAG[k]}`)}`);
  const { time } = a[until];
  const rest = /^(up to|roughly)/.test(time) ? UNTIL[until] : /^closed/.test(time) ? "unless you meet their bar" : "so ask before you promise a date";
  say(`\n  ${sign(` ${time[0].toUpperCase()}${time.slice(1)} `)} ${rest}\n`);
  field("Your work", `${a[until].work} (our estimate)`);
  field("Their queue", a[until].queue);
  field("Limit", target.limit);
  field("Scopes", path.scopes.join(" "));
  field("Their console", g.portal);
  if (g.trap) say(`\n${bold("What catches people")}\n  ${wrap(g.trap, 2)}`);
  if (g.skip) say(`\n${bold("You may not need your own app")}\n  ${wrap(g.skip.text, 2)}`);

  const needs = (g.needs ?? []).filter((n) => (!n.paths || n.paths.includes(path.key)) && STAGES.indexOf(n.stage ?? "you") <= far);
  if (needs.length) say(`\n${bold("Have these ready")}`);
  for (const n of needs) say(`  - ${wrap(n.what + (n.cost ? ` (${n.cost})` : ""), 4)}`);

  say(`\n${bold("Steps")}`);
  const wide = Math.max(...steps.map((s) => OWNER(g, s).length)) + 2;
  for (const [i, s] of steps.entries()) {
    const who = OWNER(g, s).padEnd(wide);
    say(`  ${String(i + 1).padStart(2)}  ${s.owner === "agent" ? blue(who) : who}${s.title}`);
  }
  const lost = g.facts.filter((f) => f.status === "unconfirmed").length;
  say(`\n${dim(`One step in full   ${hint(1)}`)}`);
  if (g.kit.length) say(dim(`Text to paste      ${ME} ${g.slug} --paste`));
  say(dim(`Sources            ${g.facts.length} facts, ${lost ? `${lost} not confirmed` : "all confirmed"}. ${SITE}/g/${g.slug}?path=${path.key}&for=${until}`));
}

function one(g, path, steps, n, hint) {
  const s = steps[n - 1];
  if (!s) throw new Stop(`There are ${steps.length} steps. Pick one from 1 to ${steps.length}.`, 2);
  say(`${dim(`${g.name}, step ${n} of ${steps.length}, ${OWNER(g, s)}`)}\n${bold(s.title)}\n\n${wrap(s.how)}\n`);
  field("Open", s.url);
  if (s.paste.includes("redirect")) field("Redirect URI", g.redirect);
  if (s.paste.includes("scopes")) field("Scopes", path.scopes.join(" "));
  if (/Text to paste/.test(s.how) && g.kit.length) field("Text to paste", `${ME} ${g.slug} --paste`);
  field("Done when", s.done);
  field("Not an agent", s.why);
  for (const f of factsOf(g, s.facts)) field(f.status === "unconfirmed" ? "Not confirmed" : "Source", `${f.claim}${f.url ? ` ${f.url}` : ""}`);
  if (n < steps.length) say(`\n${dim(`Next  ${hint(n + 1)}`)}`);
}

function paste(g) {
  if (!g.kit.length) throw new Stop(`There is nothing to paste for ${g.name}.`);
  for (const k of g.kit) say(`${bold(k.label)}\n\n${k.body.replaceAll("{{redirect}}", g.redirect)}\n`);
  if (/\{\{(?!redirect)\w+\}\}/.test(JSON.stringify(g.kit))) say(dim("Fill in the parts in {{braces}}."));
}

async function main() {
  let values, words;
  try {
    const flag = { type: "boolean" };
    ({ values, positionals: words } = parseArgs({
      allowPositionals: true,
      options: { for: { type: "string" }, job: { type: "string" }, paste: flag, md: flag, json: flag, live: flag, again: flag, help: { ...flag, short: "h" } },
    }));
  } catch (e) {
    throw new Stop(`${e.message.split("\n")[0]}\nSee ${ME} --help`, 2);
  }
  if (values.help || !words.length) return say(HELP);
  if (words[0] === "list" && words.length === 1) return values.json ? say(JSON.stringify(await json("/api/guides"), null, 2)) : list();

  const until = FOR[values.for ?? "any"];
  if (!until) throw new Stop(`--for takes you, first or any. You wrote "${values.for}".`, 2);
  const step = words.length > 1 && /^\d{1,2}$/.test(words.at(-1)) ? Number(words.pop()) : null;
  const slug = await find(words.join(" "), values);
  const g = await json(`/api/guides/${slug}`);
  if (!g) throw new Stop(`The guide for "${words.join(" ")}" is gone. Try again with --again.`);

  const want = values.job?.toLowerCase();
  const path = want ? g.paths.find((p) => p.key === want) ?? g.paths.find((p) => p.goal.toLowerCase().includes(want)) : g.paths[0];
  if (!path) throw new Stop(`${g.name} has no job called "${values.job}". It has:\n${g.paths.map((p) => `  --job ${p.key}  ${p.goal}`).join("\n")}`, 2);

  if (values.json) return say(JSON.stringify(g, null, 2));
  if (values.md) {
    // Without a choice you get all of it, the same as on the site.
    const pick = new URLSearchParams({ ...(want && { path: path.key }), ...(values.for && { for: until }) });
    const res = await get(`/g/${slug}/guide.md${pick.size ? `?${pick}` : ""}`);
    if (!res.ok) throw new Stop(`${SITE} answered ${res.status}. Try again in a minute.`);
    return say((await res.text()).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "").trimEnd());
  }
  if (values.paste) return paste(g);
  const steps = g.steps.filter((s) => (!s.paths || s.paths.includes(path.key)) && STAGES.indexOf(s.stage) <= STAGES.indexOf(until));
  const hint = (n) => [ME, g.slug, n, path !== g.paths[0] && `--job ${path.key}`, until !== "everyone" && `--for ${FLAG[until]}`].filter(Boolean).join(" ");
  if (step !== null) one(g, path, steps, step, hint);
  else overview(g, path, until, steps, hint);
}

// "clearance gmail --md | head" closes the pipe early. That is not an error.
process.stdout.on("error", (e) => process.exit(e.code === "EPIPE" ? 0 : 1));
main().then(
  () => (process.exitCode = 0),
  (e) => {
    tell(e instanceof Stop ? e.message : `Something went wrong: ${e.message}`);
    process.exitCode = e instanceof Stop ? e.code : 1;
  },
);
