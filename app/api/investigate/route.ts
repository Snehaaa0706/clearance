import { createHash } from "node:crypto";
import { investigate, ModelError, NotApplicable, type Progress } from "@/lib/agent";
import { bareName, findInLibrary, slugify } from "@/lib/catalog";
import { hasModel } from "@/lib/llm";
import { canPersist, getGuide, saveGuide, take } from "@/lib/store";

export const runtime = "nodejs";
export const maxDuration = 300;

const FRESH_DAYS = 14;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { query?: unknown; again?: unknown };
  const query = typeof body.query === "string" ? body.query.replace(/\s+/g, " ").trim() : "";
  const fail = (message: string, status: number) => Response.json({ error: message }, { status });

  if (query.length < 2 || query.length > 100) return fail("Type an app name or a website address.", 400);

  const known = findInLibrary(query);
  if (known) return Response.json({ slug: known.slug });
  if (!body.again) {
    const made = await getGuide(slugify(bareName(query)));
    if (made && Date.now() - Date.parse(made.createdOn) < FRESH_DAYS * 864e5) return Response.json({ slug: made.slug });
  }

  if (!hasModel()) return fail("Live research is switched off here because no API key is set. The library still works.", 503);
  if (!canPersist()) return fail("Live research is switched off here because there is nowhere to save the guide. See the README.", 503);

  // Vercel sets this header itself, so a visitor cannot fake it there.
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  const who = createHash("sha256").update(ip).digest("hex").slice(0, 16);
  const day = new Date().toISOString().slice(0, 10);
  if (!(await take(`ip:${who}`, 8, 3600))) return fail("That is 8 live investigations in an hour. Try again later.", 429);
  if (!(await take(`day:${day}`, Number(process.env.DAILY_LIMIT) || 40, 90_000))) {
    return fail("Today's limit for live investigations has been reached. The library still works.", 429);
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const emit = (p: Progress) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(p) + "\n"));
        } catch {
          open = false; // the reader left
        }
      };
      try {
        const guide = await investigate(query, emit, { signal: req.signal });
        // Never let a generated guide take the place of one we checked by hand.
        if (findInLibrary(guide.name)) {
          emit({ t: "done", slug: findInLibrary(guide.name)!.slug });
        } else {
          await saveGuide(guide);
          emit({ t: "done", slug: guide.slug });
        }
      } catch (e) {
        if (e instanceof NotApplicable) emit({ t: "none", reason: e.reason, instead: e.instead });
        else {
          console.error("investigation failed", query, e);
          emit({ t: "error", message: explain(e) });
        }
      }
      if (open) controller.close();
    },
  });
  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" },
  });
}

function explain(e: unknown) {
  if (e instanceof ModelError) {
    if (e.kind === "key") return "The model key on this server was not accepted.";
    if (e.kind === "busy") return "The free model is out of capacity right now. Wait a minute and try again. The library still works.";
    if (e.kind === "shape") return "The model could not produce a complete guide this time. Nothing was saved. Trying again often works.";
  }
  if ((e as Error)?.name === "TimeoutError" || /abort/i.test(String((e as Error)?.name))) return "It ran out of time. Nothing was saved. Trying again often works.";
  return "Something went wrong while researching this app. Nothing was saved.";
}
