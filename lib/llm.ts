import { z } from "zod";

/**
 * One function: ask a model for JSON of a known shape.
 *
 * It speaks the OpenAI chat format because almost every provider offers it. The default
 * is Google's Gemini free tier, so anyone can run this without a card. To use another
 * provider, change the environment and not the code.
 */

const DEFAULT_BASE = "https://generativelanguage.googleapis.com/v1beta/openai";

/** Tried in order. Free tiers have small daily limits per model, so each job has a spare. */
const DEFAULT_MODELS = {
  quick: "gemini-3.5-flash-lite,gemini-3.6-flash",
  careful: "gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite",
};

type Job = keyof typeof DEFAULT_MODELS;

const apiKey = () => process.env.LLM_API_KEY || process.env.GEMINI_API_KEY;
export const hasModel = () => Boolean(apiKey());

function models(job: Job) {
  const set = job === "quick" ? process.env.QUICK_MODELS : process.env.CAREFUL_MODELS;
  return (set || DEFAULT_MODELS[job]).split(",").map((m) => m.trim()).filter(Boolean);
}

export class ModelError extends Error {
  constructor(public kind: "busy" | "key" | "shape" | "other", message: string) {
    super(message);
  }
}

type Message = { role: "system" | "user" | "assistant"; content: string };

async function complete(model: string, messages: Message[], signal: AbortSignal) {
  const res = await fetch(`${process.env.LLM_BASE_URL || DEFAULT_BASE}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey()}` },
    body: JSON.stringify({ model, messages, response_format: { type: "json_object" }, reasoning_effort: "low", max_tokens: 32_000 }),
    signal,
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    if (res.status === 401 || res.status === 403 || /api key/i.test(detail)) throw new ModelError("key", detail);
    if ([404, 429, 500, 502, 503, 504].includes(res.status)) throw new ModelError("busy", `${model}: ${res.status} ${detail}`);
    throw new ModelError("other", `${model}: ${res.status} ${detail}`);
  }
  const body = (await res.json()) as { choices?: { message?: { content?: string | null } }[] };
  return body.choices?.[0]?.message?.content ?? "";
}

/** Models like to write null for "nothing here". Our optional fields want the key gone. */
export function dropNulls(v: unknown, keep = new Set(["waitDays"])): unknown {
  if (Array.isArray(v)) return v.map((x) => dropNulls(x, keep));
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v).filter(([k, x]) => x !== null || keep.has(k)).map(([k, x]) => [k, dropNulls(x, keep)]),
    );
  }
  return v;
}

function parse(text: string) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in the reply");
  return dropNulls(JSON.parse(text.slice(start, end + 1)));
}

export async function askJson<S extends z.ZodType>(opts: {
  job: Job;
  system: string;
  user: string;
  schema: S;
  signal: AbortSignal;
}): Promise<{ data: z.infer<S>; model: string }> {
  const shape = JSON.stringify(z.toJSONSchema(opts.schema, { io: "input" }));
  const messages: Message[] = [
    { role: "system", content: `${opts.system}\n\nReply with one JSON object and nothing else. It must match this JSON Schema:\n${shape}` },
    { role: "user", content: opts.user },
  ];
  let last: ModelError | undefined;

  for (const model of models(opts.job)) {
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const text = await complete(model, messages, opts.signal);
        let problem: string;
        try {
          const checked = opts.schema.safeParse(parse(text));
          if (checked.success) return { data: checked.data, model };
          problem = checked.error.issues.slice(0, 12).map((i) => `${i.path.join(".")}: ${i.message}`).join("\n");
        } catch (e) {
          problem = (e as Error).message;
        }
        last = new ModelError("shape", `${model}: ${problem}`);
        messages.push({ role: "assistant", content: text }, { role: "user", content: `That did not match the schema. Fix these and send the whole object again:\n${problem}` });
      }
      messages.length = 2; // a fresh start for the next model
    } catch (e) {
      if (!(e instanceof ModelError) || e.kind !== "busy") throw e;
      last = e;
    }
  }
  throw last ?? new ModelError("other", "No model is configured.");
}
