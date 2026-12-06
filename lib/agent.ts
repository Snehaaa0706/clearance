import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { RESEARCH, WRITE } from "./prompts";
import { likelyHosts, probeHosts, cleanHost } from "./probe";
import { Draft, type Guide } from "./schema";
import { settle, sameUrl, type Page, type ProbeResult } from "./verify";
import { composioStatus, slugify } from "./catalog";

/**
 * Two calls, on purpose.
 *
 * 1. Research: the model searches, opens pages and runs our probe. We keep the raw text
 *    of every page it opens.
 * 2. Writing: a fresh call that sees only those pages and test results, not the first
 *    conversation. If it did not get opened, it cannot get into the guide.
 *
 * Then lib/verify.ts checks the result in code. The split also means a slow research
 * phase can be cut off and still produce a guide from what it read.
 */

const RESEARCH_MODEL = process.env.RESEARCH_MODEL || "claude-sonnet-5-5";
const WRITER_MODEL = process.env.WRITER_MODEL || "claude-sonnet-5-5";
const RESEARCH_MS = 130_000;
const WRITE_MS = 140_000;
const MAX_ROUNDS = 8;
const PAGE_CHARS = 32_000;

export type Progress =
  | { t: "search"; q: string }
  | { t: "read"; url: string; title?: string; words: number }
  | { t: "miss"; url: string; why: string }
  | { t: "probe"; tried: number; found: { url: string; registration: boolean }[] }
  | { t: "writing"; pages: number }
  | { t: "checking" }
  | { t: "checked"; confirmed: number; total: number; adjustments: string[] }
  | { t: "none"; reason: string; instead?: string }
  | { t: "done"; slug: string }
  | { t: "error"; message: string };

type Emit = (p: Progress) => void;

const probeTool: Anthropic.Messages.Tool = {
  name: "probe_oauth",
  description:
    "Asks up to 8 hosts for their public OAuth metadata (/.well-known/oauth-authorization-server and /.well-known/openid-configuration). Read-only. Tells you the endpoints, scopes, and whether clients can register themselves.",
  input_schema: {
    type: "object",
    properties: { hosts: { type: "array", items: { type: "string" }, description: "Hostnames, e.g. mcp.example.com" } },
    required: ["hosts"],
  },
};

export class NotApplicable extends Error {
  constructor(public reason: string, public instead?: string) {
    super(reason);
  }
}

type Found = { pages: Page[]; probes: ProbeResult[]; searches: number; notes: string };

function reportProbes(results: ProbeResult[], emit: Emit) {
  emit({
    t: "probe",
    tried: new Set(results.map((r) => new URL(r.url).hostname)).size,
    found: results.filter((r) => r.ok).map((r) => ({ url: r.url, registration: !!r.registrationEndpoint })),
  });
}

/** Picks what we need out of a stream as it happens, so nothing is lost if we cut it off. */
function collect(block: Anthropic.Messages.ContentBlock, found: Found, opened: Map<string, string>, emit: Emit) {
  if (block.type === "server_tool_use") {
    const input = block.input as { query?: string; url?: string };
    if (block.name === "web_search" && input.query) {
      found.searches++;
      emit({ t: "search", q: input.query });
    }
    if (block.name === "web_fetch" && input.url) opened.set(block.id, input.url);
  }
  if (block.type === "web_fetch_tool_result") {
    const asked = opened.get(block.tool_use_id) ?? "";
    const c = block.content;
    if (c.type !== "web_fetch_result") {
      if (asked) emit({ t: "miss", url: asked, why: c.error_code.replaceAll("_", " ") });
      return;
    }
    const src = c.content.source;
    if (src.type !== "text") {
      emit({ t: "miss", url: c.url, why: "PDF, cannot be checked word for word" });
      return;
    }
    if (found.pages.some((p) => sameUrl(p.url, c.url))) return;
    const title = c.content.title ?? undefined;
    found.pages.push({ url: c.url, title, text: src.data });
    emit({ t: "read", url: c.url, title, words: src.data.split(/\s+/).length });
  }
}

async function research(client: Anthropic, query: string, emit: Emit, outer?: AbortSignal): Promise<Found> {
  const found: Found = { pages: [], probes: [], searches: 0, notes: "" };
  const opened = new Map<string, string>();
  const timer = AbortSignal.timeout(RESEARCH_MS);
  const signal = outer ? AbortSignal.any([timer, outer]) : timer;

  let opening = `Provider: ${query}`;
  const host = query.includes(".") ? cleanHost(query) : null;
  if (host) {
    // They gave us a site, so start testing before the model has said a word.
    found.probes = await probeHosts(likelyHosts(host));
    reportProbes(found.probes, emit);
    opening += `\nWebsite: https://${host}\nprobe_oauth has already been run on the usual hosts:\n${describeProbes(found.probes)}`;
  }

  const messages: Anthropic.Messages.MessageParam[] = [{ role: "user", content: opening }];
  const tools: Anthropic.Messages.ToolUnion[] = [
    { type: "web_search_20250305", name: "web_search", max_uses: 6 },
    { type: "web_fetch_20250910", name: "web_fetch", max_uses: 12, max_content_tokens: 9000 },
    probeTool,
  ];

  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const stream = client.messages.stream(
        {
          model: RESEARCH_MODEL,
          max_tokens: 6000,
          system: RESEARCH,
          tools,
          messages,
          cache_control: { type: "ephemeral" },
          output_config: { effort: "low" },
        },
        { signal },
      );
      stream.on("contentBlock", (b) => collect(b, found, opened, emit));
      const msg = await stream.finalMessage();
      messages.push({ role: "assistant", content: msg.content });

      if (msg.stop_reason === "pause_turn") continue;
      if (msg.stop_reason !== "tool_use") {
        found.notes = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
        break;
      }
      const results: Anthropic.Messages.ToolResultBlockParam[] = [];
      for (const b of msg.content) {
        if (b.type !== "tool_use") continue;
        const hosts = (b.input as { hosts?: unknown }).hosts;
        const r = await probeHosts(Array.isArray(hosts) ? hosts.map(String) : []);
        found.probes.push(...r.filter((x) => !found.probes.some((y) => y.url === x.url)));
        reportProbes(r, emit);
        results.push({ type: "tool_result", tool_use_id: b.id, content: describeProbes(r) });
      }
      messages.push({ role: "user", content: results });
    }
  } catch (e) {
    // Out of time is fine as long as we read something. Anything else is a real failure.
    if (outer?.aborted || !timer.aborted || found.pages.length < 2) throw e;
    found.notes = "Research was cut off by the time limit. Anything not covered by the pages below was not looked at. Say so in unknowns.";
  }
  return found;
}

function describeProbes(rs: ProbeResult[]) {
  if (!rs.length) return "None of those hosts exist.";
  return rs
    .map((r) =>
      r.ok
        ? `${r.url}: issuer ${r.issuer}. Registration endpoint: ${r.registrationEndpoint ?? "none listed"}. Client ID metadata documents: ${r.clientIdMetadata ? "yes" : "not listed"}.${r.scopes?.length ? ` Scopes: ${r.scopes.join(" ")}` : ""}`
        : `${r.url}: no metadata (${r.status ?? "no answer"})`,
    )
    .join("\n");
}

async function write(client: Anthropic, query: string, found: Found, today: string, outer?: AbortSignal): Promise<Draft> {
  const timer = AbortSignal.timeout(WRITE_MS);
  const signal = outer ? AbortSignal.any([timer, outer]) : timer;
  const tools: Anthropic.Messages.Tool[] = [
    {
      name: "save_guide",
      description: "Saves the finished guide.",
      input_schema: z.toJSONSchema(Draft, { io: "input" }) as Anthropic.Messages.Tool.InputSchema,
    },
    {
      name: "no_guide",
      description: "Use when the provider has no user-facing OAuth (for example API keys only), or the product cannot be identified.",
      input_schema: {
        type: "object",
        properties: {
          reason: { type: "string", description: "One or two sentences for the developer." },
          instead: { type: "string", description: "What they should do instead, if the pages say." },
        },
        required: ["reason"],
      },
    },
  ];
  const sources = found.pages
    .map((p, i) => `<page n="${i + 1}" url="${p.url}">\n${p.title ? p.title + "\n" : ""}${p.text.slice(0, PAGE_CHARS)}\n</page>`)
    .join("\n\n");
  const messages: Anthropic.Messages.MessageParam[] = [
    {
      role: "user",
      content: `Today is ${today}. The developer asked about: ${query}\n\n${sources}\n\n<tests>\n${describeProbes(found.probes)}\n</tests>\n\n<researcher_notes>\n${found.notes}\n</researcher_notes>\n\nWrite the guide now by calling save_guide.`,
    },
  ];

  for (let attempt = 0; attempt < 2; attempt++) {
    const msg = await client.messages
      .stream(
        {
          model: WRITER_MODEL,
          max_tokens: 16000,
          system: WRITE,
          tools,
          messages,
          cache_control: { type: "ephemeral" },
          output_config: { effort: "low" },
        },
        { signal },
      )
      .finalMessage();
    const call = msg.content.find((b) => b.type === "tool_use");
    if (call?.name === "no_guide") {
      const { reason, instead } = call.input as { reason: string; instead?: string };
      throw new NotApplicable(reason, instead);
    }
    const parsed = Draft.safeParse(call?.input);
    if (parsed.success) return parsed.data;
    messages.push({ role: "assistant", content: msg.content });
    const problems = call
      ? parsed.error.issues.slice(0, 12).map((i) => `${i.path.join(".")}: ${i.message}`).join("\n")
      : "You replied without calling a tool.";
    const fix = `Fix these and call save_guide again with the whole guide:\n${problems}`;
    messages.push({
      role: "user",
      content: call ? [{ type: "tool_result", tool_use_id: call.id, is_error: true, content: fix }] : fix,
    });
  }
  throw new Error("The guide came back in the wrong shape twice.");
}

export async function investigate(query: string, emit: Emit, opts: { signal?: AbortSignal; client?: Anthropic } = {}): Promise<Guide> {
  const client = opts.client ?? new Anthropic({ maxRetries: 2 });
  const started = Date.now();
  const today = new Date().toISOString().slice(0, 10);

  const found = await research(client, query, emit, opts.signal);
  if (!found.pages.length) {
    throw new NotApplicable("No developer pages could be opened for that name.", "Try the app's website address instead of its name.");
  }
  emit({ t: "writing", pages: found.pages.length });
  const draft = await write(client, query, found, today, opts.signal);

  emit({ t: "checking" });
  const { guide, adjustments } = settle(draft, { pages: found.pages, probes: found.probes, today });
  emit({
    t: "checked",
    confirmed: guide.facts.filter((f) => f.status !== "unconfirmed").length,
    total: guide.facts.length,
    adjustments,
  });

  return {
    ...guide,
    slug: slugify(guide.name),
    composioManaged: composioStatus(guide.name),
    origin: "agent",
    createdOn: today,
    run: {
      query,
      seconds: Math.round((Date.now() - started) / 1000),
      searches: found.searches,
      pages: found.pages.map(({ url, title }) => ({ url, title })),
      probes: found.probes.length,
      model: WRITER_MODEL,
      adjustments,
    },
  };
}
