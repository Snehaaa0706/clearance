import { z } from "zod";

/**
 * One function: ask a model for JSON of a known shape.
 *
 * It speaks the OpenAI chat format because almost every provider offers it. The default
 * is Google's Gemini free tier, so anyone can run this without a card. To use another
 * provider, change the environment and not the code.
 *
 * Free models are often busy, and some accept a question and never answer it. So we do not
 * queue behind one. We ask the first, and bring in the next if it fails or stays silent. The
 * first to start writing gets the job and the others are dropped.
 */

const DEFAULT_BASE = "https://generativelanguage.googleapis.com/v1beta/openai";

/** Best first. The last one is the safety net: quick and always there, but weaker. */
const DEFAULT_MODELS = {
  quick: "gemini-3.5-flash-lite,gemini-3.5-flash,gemini-3.6-flash",
  careful: "gemini-4-hydrogen,gemini-3.6-flash,gemini-3.8-flash,gemini-3.5-flash,gemini-3.5-flash-lite",
};

/** Milliseconds. Tests make these small. */
export const patience = {
  /** Silence before we also ask the next model. Each ask counts against a small daily allowance. */
  next: { quick: 6_000, careful: 18_000 },
  /** When the safety net may join, if nobody has started writing. */
  net: { quick: 12_000, careful: 75_000 },
  /** Before asking a busy model again. */
  again: 6_000,
  /** When we stop waiting for anyone to start. */
  quit: { quick: 30_000, careful: 110_000 },
};

type Job = keyof typeof DEFAULT_MODELS;

const apiKey = () => process.env.LLM_API_KEY || process.env.GEMINI_API_KEY;
export const hasModel = () => Boolean(apiKey());

function models(job: Job) {
  const set = job === "quick" ? process.env.QUICK_MODELS : process.env.CAREFUL_MODELS;
  return (set || DEFAULT_MODELS[job]).split(",").map((m) => m.trim()).filter(Boolean);
}

export class ModelError extends Error {
  constructor(public kind: "busy" | "out" | "key" | "shape", message: string) {
    super(message);
  }
}

type Message = { role: "system" | "user" | "assistant"; content: string };

type Effort = "low" | "medium";

const ask = (effort: Effort, model: string, messages: Message[], signal: AbortSignal) =>
  fetch(`${process.env.LLM_BASE_URL || DEFAULT_BASE}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey()}` },
    body: JSON.stringify({ model, messages, stream: true, response_format: { type: "json_object" }, reasoning_effort: effort, max_tokens: 32_000 }),
    signal,
  });

/** Reads the answer as it is written, so the person watching can see it move. */
async function complete(effort: Effort, model: string, messages: Message[], signal: AbortSignal, onText: (soFar: string) => void) {
  let text = "";
  try {
    const res = await ask(effort, model, messages, signal);
    if (!res.ok) {
      const detail = (await res.text()).replace(/\s+/g, " ").slice(0, 2000);
      const line = `${model}: ${res.status} ${detail.slice(0, 300)}`;
      if (res.status === 401 || res.status === 403 || /api key/i.test(detail)) throw new ModelError("key", line);
      // A limit per minute lifts while we wait. A daily one, or a model this key cannot use, does not.
      throw new ModelError(res.status >= 500 || (res.status === 429 && /per.?minute/i.test(detail)) ? "busy" : "out", line);
    }
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        const data = line.startsWith("data:") ? line.slice(5).trim() : "";
        if (!data || data === "[DONE]") continue;
        const part = (JSON.parse(data) as { choices?: { delta?: { content?: string | null } }[] }).choices?.[0]?.delta?.content;
        if (!part) continue;
        text += part;
        onText(text);
      }
    }
    return text;
  } catch (e) {
    if (e instanceof ModelError || signal.aborted) throw e;
    throw new ModelError("busy", `${model}: ${(e as Error).message}`);
  }
}

type Answer = { text: string; model: string };

/** Asks several models, a little apart. Whoever starts writing first gets to finish. */
async function firstToWrite(opts: {
  job: Job;
  effort: Effort;
  names: string[];
  /** The last name is the safety net. */
  hasNet: boolean;
  messages: Message[];
  signal: AbortSignal;
  onText?: (soFar: string) => void;
  onBusy?: (model: string) => void;
}) {
  const { job, names, signal } = opts;
  const began = Date.now();
  const left = (ms: number) => Math.max(0, began + ms - Date.now());
  const lanes = names.map((model) => ({ model, stop: new AbortController(), go: () => {} }));
  const net = opts.hasNet ? names.length - 1 : -1;
  let winner: string | undefined;
  let gaveUp = 0;

  const sleep = (ms: number, stop: AbortSignal) =>
    new Promise<void>((done) => {
      const t = setTimeout(done, ms);
      stop.addEventListener("abort", () => (clearTimeout(t), done()), { once: true });
    });

  const run = async (i: number): Promise<Answer> => {
    const { model, stop } = lanes[i];
    const both = AbortSignal.any([signal, stop.signal]);
    if (i > 0) await Promise.race([sleep(i === net ? patience.net[job] : i * patience.next[job], both), new Promise<void>((r) => (lanes[i].go = r))]);
    for (let told = false; ; ) {
      both.throwIfAborted();
      try {
        const text = await complete(opts.effort, model, opts.messages, both, (soFar) => {
          if (!winner) {
            winner = model;
            for (const l of lanes) if (l.model !== model) l.stop.abort();
          }
          opts.onText?.(soFar);
        });
        if (!winner) throw new ModelError("busy", `${model}: empty answer`);
        console.log(`${job} ${model}: ${text.length} characters in ${Math.round((Date.now() - began) / 1000)}s`);
        return { text, model };
      } catch (e) {
        if (!(e instanceof ModelError) || !["busy", "out"].includes(e.kind)) throw e;
        if (!told) {
          told = true;
          console.warn(e.message);
          opts.onBusy?.(model);
        }
        const final = e.kind === "out" || winner === model || left(patience.net[job]) === 0;
        if (i + 1 < net || (net < 0 && i + 1 < names.length)) lanes[i + 1].go();
        if (final) {
          // With every better model out of the running there is no reason to hold the net back.
          if (++gaveUp >= net && net > 0 && i !== net) lanes[net].go();
          throw e;
        }
        await sleep(patience.again, both);
      }
    }
  };

  const quit = setTimeout(() => {
    if (!winner) for (const l of lanes) l.stop.abort();
  }, patience.quit[job]);
  try {
    return await new Promise<Answer>((resolve, reject) => {
      let open = names.length;
      let last: unknown;
      names.forEach((_, i) =>
        run(i).then(resolve, (e) => {
          // A bad key will not get better with another model.
          if (e instanceof ModelError && e.kind === "key") return reject(e);
          if (e instanceof ModelError) last = e;
          if (--open === 0) reject(signal.aborted ? signal.reason : (last ?? new ModelError("busy", "no model answered in time")));
        }),
      );
    });
  } finally {
    clearTimeout(quit);
    for (const l of lanes) l.stop.abort();
  }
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
  /** An earlier answer and what we thought of it. */
  then?: { answer: unknown; reply: string };
  schema: S;
  signal: AbortSignal;
  effort?: Effort;
  /** Leave the safety net out. For work where a weak answer is worse than none. */
  strongOnly?: boolean;
  /** Fixes small slips before the schema sees them, so they do not cost another full answer. */
  tidy?: (v: unknown) => unknown;
  onText?: (soFar: string) => void;
  /** Told when an answer has to be redone, by the same model or the next one. */
  onRedo?: (why: "shape" | "busy", model: string) => void;
}): Promise<{ data: z.infer<S>; model: string; weak: boolean }> {
  const shape = JSON.stringify(z.toJSONSchema(opts.schema, { io: "input" }));
  const messages: Message[] = [
    { role: "system", content: `${opts.system}\n\nReply with one JSON object and nothing else. It must match this JSON Schema:\n${shape}` },
    { role: "user", content: opts.user },
  ];
  if (opts.then) messages.push({ role: "assistant", content: JSON.stringify(opts.then.answer) }, { role: "user", content: opts.then.reply });
  const all = models(opts.job);
  const hasNet = all.length > 1 && !opts.strongOnly;
  const names = opts.strongOnly && all.length > 1 ? all.slice(0, -1) : all;
  let last: ModelError | undefined;

  for (let attempt = 0; attempt < 3; attempt++) {
    let answer: Answer;
    try {
      answer = await firstToWrite({
        ...opts,
        effort: opts.effort ?? "low",
        names,
        hasNet,
        messages,
        onBusy: (m) => opts.onRedo?.("busy", m),
      });
    } catch (e) {
      if (attempt > 0 || !(e instanceof ModelError) || e.kind !== "busy") throw e;
      continue; // one broke off half way, or nobody was free. Ask round once more.
    }
    const { text, model } = answer;
    let problem: string;
    try {
      const value = parse(text);
      const checked = opts.schema.safeParse(opts.tidy ? opts.tidy(value) : value);
      if (checked.success) return { data: checked.data, model, weak: hasNet && model === names.at(-1) };
      problem = checked.error.issues.slice(0, 12).map((i) => `${i.path.join(".")}: ${i.message}`).join("\n");
    } catch (e) {
      problem = (e as Error).message;
    }
    last = new ModelError("shape", `${model}: ${problem}`);
    console.warn(last.message);
    opts.onRedo?.("shape", model);
    messages.push({ role: "assistant", content: text }, { role: "user", content: `That did not match the schema. Fix these and send the whole object again:\n${problem}` });
  }
  throw last ?? new ModelError("busy", "no model answered in time");
}
