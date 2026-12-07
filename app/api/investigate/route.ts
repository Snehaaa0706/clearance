import { createHash } from "node:crypto";
import { after } from "next/server";
import { investigate, ModelError, NotApplicable, type Progress } from "@/lib/agent";
import { bareName, findInLibrary, slugify } from "@/lib/catalog";
import { hasModel } from "@/lib/llm";
import { isWeaker } from "@/lib/review";
import type { Guide } from "@/lib/schema";
import { canPersist, getGuide, getRun, saveGuide, setRun, take, type Run } from "@/lib/store";

export const runtime = "nodejs";
export const maxDuration = 300;

const FRESH_DAYS = 14;
const BEAT_MS = 4_000;

const keyFor = (query: string) => slugify(bareName(query));

/** Asking again should not cost you a better guide. Returns the recent one if it is better supported. */
async function better(g: Guide) {
  const old = await getGuide(g.slug);
  if (!old?.run || Date.now() - Date.parse(old.createdOn) > FRESH_DAYS * 86_400_000) return null;
  return isWeaker(g, old) ? old : null;
}

/** How a question is getting on. The page asks when its own connection dropped. */
export async function GET(req: Request) {
  const query = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  const run = query ? await getRun(keyFor(query)) : null;
  return Response.json(run ?? { state: "gone" }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { query?: unknown; again?: unknown };
  const query = typeof body.query === "string" ? body.query.replace(/\s+/g, " ").trim() : "";
  const fail = (message: string, status: number) => Response.json({ error: message }, { status });

  if (query.length < 2 || query.length > 100) return fail("Type an app name or a website address.", 400);

  const known = findInLibrary(query);
  if (known) return Response.json({ slug: known.slug });
  const key = keyFor(query);
  const before = await getRun(key).catch(() => null);
  if (before?.state === "running") return Response.json({ running: true });
  if (!body.again) {
    const made = await getGuide(before?.state === "done" ? before.slug : key);
    if (made && Date.now() - Date.parse(made.createdOn) < FRESH_DAYS * 864e5) return Response.json({ slug: made.slug });
  }

  if (!hasModel()) return fail("Live research is switched off here because no API key is set. The library still works.", 503);
  if (!canPersist()) return fail("Live research is switched off here because there is nowhere to save the guide. See the README.", 503);

  // Vercel sets this header itself, so a visitor cannot fake it there.
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  const who = createHash("sha256").update(ip).digest("hex").slice(0, 16);
  const day = new Date().toISOString().slice(0, 10);
  if (!(await take(`ip:${who}`, 12, 3600))) return fail("That is 12 live investigations in an hour. Try again later.", 429);
  if (!(await take(`day:${day}`, Number(process.env.DAILY_LIMIT) || 40, 90_000))) {
    return fail("Today's limit for live investigations has been reached. The library still works.", 429);
  }

  const encoder = new TextEncoder();
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start: (c) => void (controller = c),
    cancel: () => void (controller = null),
  });
  const send = (line: string) => {
    try {
      controller?.enqueue(encoder.encode(line + "\n"));
    } catch {
      controller = null; // the reader left, and the job carries on
    }
  };
  // Kept as well as sent, so a page that lost its connection can still show what is happening.
  const log: Progress[] = [];
  let words = 0;
  const emit = (p: Progress) => {
    if (p.t === "words") words = p.words;
    else {
      words = 0;
      log.push(p);
    }
    send(JSON.stringify(p));
  };

  const work = async (): Promise<Run> => {
    try {
      // Never let a generated guide take the place of one we checked by hand.
      const save = async (g: Guide) => {
        const ours = findInLibrary(g.name) ?? (await better(g));
        if (!ours) await saveGuide(g);
        return ours?.slug ?? g.slug;
      };
      const guide = await investigate(query, emit, {
        onFirst: async (g) => emit({ t: "ready", slug: await save(g) }),
      });
      return { state: "done", slug: await save(guide) };
    } catch (e) {
      if (e instanceof NotApplicable) return { state: "none", reason: e.reason, instead: e.instead };
      console.error("investigation failed", query, e);
      return { state: "error", message: explain(e) };
    }
  };

  const job = async () => {
    // An empty line keeps the connection open while a model thinks. The short expiry means a
    // crashed job stops looking like a running one.
    const alive = () => setRun(key, { state: "running", log, words }, 45).catch(() => {});
    await alive();
    const beat = setInterval(() => {
      send("");
      void alive();
    }, BEAT_MS);
    const run = await work();
    clearInterval(beat);
    await setRun(key, run, run.state === "done" ? FRESH_DAYS * 86_400 : 600).catch(() => {});
    const { state, ...rest } = run;
    if (state !== "running") emit({ t: state, ...rest } as Progress);
    try {
      controller?.close();
    } catch {}
  };
  after(job());

  // no-transform: a compressor holds small writes back, and a quiet line gets cut.
  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" },
  });
}

function explain(e: unknown) {
  if (e instanceof ModelError) {
    if (e.kind === "key") return "The model key on this server was not accepted.";
    if (e.kind === "busy" || e.kind === "out") return "The free model is out of capacity right now. Wait a minute and try again. The library still works.";
    if (e.kind === "shape") return "The model could not produce a complete guide this time. Nothing was saved. Trying again often works.";
  }
  if ((e as Error)?.name === "TimeoutError" || /abort/i.test(String((e as Error)?.name))) return "It ran out of time. Nothing was saved. Trying again often works.";
  return "Something went wrong while researching this app. Nothing was saved.";
}
