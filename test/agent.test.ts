import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import { after, before, test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { investigate, NotApplicable, type Progress } from "../lib/agent";
import { Guide } from "../lib/schema";
import { draft, PAGES } from "./fixtures";

/**
 * Runs the real agent code and the real SDK against a small server that speaks the
 * Messages streaming format. It checks our plumbing, not the model's judgement.
 */

type Reply = { stop: string; content: Record<string, unknown>[] };
let replies: Reply[] = [];
let requests: any[] = [];

const server = createServer(async (req: IncomingMessage, res) => {
  let raw = "";
  for await (const c of req) raw += c;
  requests.push(JSON.parse(raw));
  const r = replies.shift();
  if (!r) return void res.writeHead(500).end();
  res.writeHead(200, { "content-type": "text/event-stream" });
  const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  send("message_start", { message: { id: "msg_1", type: "message", role: "assistant", model: "test", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
  r.content.forEach((b, index) => {
    const tool = b.type === "server_tool_use" || b.type === "tool_use";
    send("content_block_start", { index, content_block: tool ? { ...b, input: {} } : b.type === "text" ? { type: "text", text: "" } : b });
    if (tool) send("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(b.input) } });
    if (b.type === "text") send("content_block_delta", { index, delta: { type: "text_delta", text: b.text } });
    send("content_block_stop", { index });
  });
  send("message_delta", { delta: { stop_reason: r.stop, stop_sequence: null }, usage: { output_tokens: 1 } });
  send("message_stop", {});
  res.end();
});

let client: Anthropic;
before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const a = server.address() as { port: number };
  client = new Anthropic({ apiKey: "test", baseURL: `http://127.0.0.1:${a.port}`, maxRetries: 0 });
});
after(() => server.close());

const fetched = (i: number, id: string) => [
  { type: "server_tool_use", id, name: "web_fetch", input: { url: PAGES[i].url } },
  { type: "web_fetch_tool_result", tool_use_id: id, content: { type: "web_fetch_result", url: PAGES[i].url, retrieved_at: null, content: { type: "document", title: PAGES[i].title, source: { type: "text", media_type: "text/plain", data: PAGES[i].text } } } },
];
const save = (input: unknown, id = "toolu_s"): Reply => ({ stop: "tool_use", content: [{ type: "tool_use", id, name: "save_guide", input }] });
const run = async (q: string) => {
  const log: Progress[] = [];
  requests = [];
  const guide = await investigate(q, (p) => log.push(p), { client });
  return { guide, log };
};

test("search, pause, probe, write, repair and check", async () => {
  const broken = { ...draft(), paths: [] };
  replies = [
    { stop: "pause_turn", content: [{ type: "server_tool_use", id: "s1", name: "web_search", input: { query: "acme oauth app review" } }, { type: "web_search_tool_result", tool_use_id: "s1", content: [] }, ...fetched(0, "s2")] },
    { stop: "tool_use", content: [...fetched(1, "s3"), { type: "server_tool_use", id: "s4", name: "web_fetch", input: { url: "https://docs.acme.test/gone" } }, { type: "web_fetch_tool_result", tool_use_id: "s4", content: { type: "web_fetch_tool_result_error", error_code: "url_not_accessible" } }, { type: "tool_use", id: "t1", name: "probe_oauth", input: { hosts: ["mcp.acme.invalid", "169.254.169.254"] } }] },
    { stop: "end_turn", content: [{ type: "text", text: "Found the review page." }] },
    save(broken, "toolu_a"),
    save(draft(), "toolu_b"),
  ];
  const { guide, log } = await run("Acme");

  Guide.parse(guide);
  assert.equal(guide.slug, "acme");
  assert.equal(guide.origin, "agent");
  assert.deepEqual(log.map((p) => p.t), ["search", "read", "read", "miss", "probe", "writing", "checking", "checked"]);
  assert.equal(guide.run!.pages.length, 2);
  assert.equal(guide.facts.find((f) => f.id === "f1")!.status, "official");
  assert.equal(guide.facts.find((f) => f.id === "f3")!.status, "unconfirmed");
  assert.equal(guide.facts.find((f) => f.id === "f4")!.status, "unconfirmed", "that host was never probed");

  // The second request continues the paused turn. The third answers the probe with tool results only.
  assert.equal(requests[1].messages.at(-1).role, "assistant");
  assert.deepEqual(requests[2].messages.at(-1).content.map((b: any) => b.type), ["tool_result"]);
  // The writer starts fresh: it sees page text, and none of the research conversation.
  assert.equal(requests[3].messages.length, 1);
  assert.match(requests[3].messages[0].content, /up to 5 business days/);
  assert.match(requests[4].messages.at(-1).content[0].content, /paths/);
  // Current models reject these settings with a 400.
  for (const r of requests) {
    assert.equal(r.tool_choice, undefined);
    assert.equal(r.temperature, undefined);
  }
});

test("an app without OAuth ends in an explanation, not a guide", async () => {
  replies = [
    { stop: "end_turn", content: [...fetched(0, "s1"), { type: "text", text: "API keys only." }] },
    { stop: "tool_use", content: [{ type: "tool_use", id: "n", name: "no_guide", input: { reason: "Acme uses API keys.", instead: "Create a key in settings." } }] },
  ];
  await assert.rejects(run("Acme"), (e) => e instanceof NotApplicable && e.instead === "Create a key in settings.");
});

test("nothing readable means no guide", async () => {
  replies = [{ stop: "end_turn", content: [{ type: "text", text: "I could not find it." }] }];
  await assert.rejects(run("zzzz"), NotApplicable);
});

test("two bad drafts fail loudly", async () => {
  replies = [{ stop: "end_turn", content: [...fetched(0, "s1"), { type: "text", text: "ok" }] }, save({}), { stop: "end_turn", content: [{ type: "text", text: "Here is the guide." }] }];
  await assert.rejects(run("Acme"), /wrong shape/);
});
