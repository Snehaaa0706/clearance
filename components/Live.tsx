"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Progress } from "@/lib/agent";

const short = (u: string) => {
  try {
    const x = new URL(u);
    return x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/$/, "");
  } catch {
    return u;
  }
};

function Line({ p }: { p: Progress }) {
  switch (p.t) {
    case "start":
      return <><b>Looking into</b> {p.product} <small>{p.site}</small></>;
    case "read":
      return <><b>Read</b> <a href={p.url}>{p.title || short(p.url)}</a> <small>{short(p.url)}, {p.words.toLocaleString("en-GB")} words</small></>;
    case "miss":
      return <><b>Could not open</b> {short(p.url)} <small>{p.why}</small></>;
    case "probe": {
      if (p.tried === 0) return <><b>Tested</b> for OAuth metadata. None of the hosts it tried exist.</>;
      const self = p.found.filter((f) => f.registration);
      return (
        <>
          <b>Tested</b> {p.tried} {p.tried === 1 ? "host" : "hosts"} for OAuth metadata.{" "}
          {p.found.length === 0
            ? "None publish any."
            : `${p.found.map((f) => new URL(f.url).hostname).filter((h, i, a) => a.indexOf(h) === i).join(", ")} answered.`}{" "}
          {self.length > 0 && `${new URL(self[0].url).hostname} may let clients register themselves.`}
        </>
      );
    }
    case "writing":
      return <><b>Writing</b> from {p.pages} pages. This takes a minute or two.</>;
    case "redo":
      return p.why === "busy" ? <><b>Busy</b> {p.model}. Asking another model too.</> : <><b>Incomplete</b> answer from {p.model}. Asking for the missing parts.</>;
    case "checking":
      return <><b>Checking</b> each fact against the pages it came from.</>;
    case "review":
      return (
        <>
          <b>Sent it back</b> {p.notes.length ? `with ${p.notes.length} ${p.notes.length === 1 ? "note" : "notes"}, to be read again as the developer who has to follow it.` : "to be read again as the developer who has to follow it."}
          {p.notes.length > 0 && <ul>{p.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
        </>
      );
    case "ready":
      return <><b>First version is ready.</b> <Link href={`/g/${p.slug}`} target="_blank">Read it now</Link>, or wait here for the second draft. It will have the same link.</>;
    case "again":
      return <><b>Starting over</b> with a better model. The first draft came from a small one because the others were busy.</>;
    case "checked":
      return <><b>Confirmed</b> {p.confirmed} of {p.total} facts.{p.adjustments.length > 0 && ` Pulled back ${p.adjustments.length} ${p.adjustments.length === 1 ? "claim" : "claims"}.`}</>;
    default:
      return null;
  }
}

const QUIET_MS = 15_000;
const PHASES = ["Read the docs", "Write the guide", "Check every fact", "Second draft"];

/** Where the run has got to, worked out from what it has told us. */
function phase(log: Progress[]) {
  const seen = (t: Progress["t"]) => log.some((p) => p.t === t);
  if (seen("checked")) return 4;
  if (seen("review") || seen("again")) return 3;
  if (seen("checking")) return 2;
  return seen("writing") ? 1 : 0;
}

export function Live({ query, again }: { query: string; again: boolean }) {
  const router = useRouter();
  const [log, setLog] = useState<Progress[]>([]);
  const [seconds, setSeconds] = useState(0);
  const [words, setWords] = useState(0);
  const [state, setState] = useState<"running" | "stopped">("running");
  const [end, setEnd] = useState<{ title: string; text: string } | null>(null);
  const started = useRef(false);

  const run = useCallback(async () => {
    setLog([]);
    setEnd(null);
    setSeconds(0);
    setWords(0);
    setState("running");
    const stop = (title: string, text: string) => {
      setEnd({ title, text });
      setState("stopped");
    };
    /** Deals with an ending. Returns false for anything that is not one. */
    const finish = (p: { t: string; slug?: string; reason?: string; instead?: string; message?: string }) => {
      if (p.t === "done") router.replace(`/g/${p.slug}`);
      else if (p.t === "none") stop("There is no guide to write", [p.reason, p.instead].filter(Boolean).join(" "));
      else if (p.t === "error") stop("This one did not finish", p.message ?? "");
      else return false;
      return true;
    };
    /** The job runs on the server. If we lose the line, ask how it is getting on. */
    const follow = async () => {
      let misses = 0;
      while (misses < 5) {
        try {
          const { state: t, ...rest } = await (await fetch(`/api/investigate?q=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(10_000) })).json();
          if (finish({ t, ...rest })) return;
          if (t === "running") {
            setLog(rest.log);
            setWords(rest.words);
          }
          misses = t === "running" ? 0 : misses + 1;
        } catch {
          misses++;
        }
        await new Promise((r) => setTimeout(r, 3000));
      }
      stop("The connection dropped", "Nothing was saved. Try again.");
    };
    try {
      const res = await fetch("/api/investigate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query, again }),
      });
      if (!res.headers.get("content-type")?.includes("ndjson")) {
        const j = (await res.json()) as { slug?: string; error?: string; running?: boolean };
        if (j.running) return void follow();
        return j.slug ? router.replace(`/g/${j.slug}`) : stop("Live research is not available", j.error ?? "Unknown error.");
      }
      const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
      // The server sends something every few seconds. A line that goes quiet is dead, even if
      // nobody has told the browser yet.
      const read = () => {
        let timer: ReturnType<typeof setTimeout>;
        const quiet = new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error("quiet")), QUIET_MS)));
        return Promise.race([reader.read(), quiet]).finally(() => clearTimeout(timer));
      };
      let buffer = "";
      for (;;) {
        const { value, done } = await read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const l of lines) {
          if (!l) continue;
          const p = JSON.parse(l) as Progress;
          if (finish(p)) return;
          if (p.t === "words") setWords(p.words);
          else {
            setWords(0);
            setLog((x) => [...x, p]);
          }
        }
      }
      await follow();
    } catch {
      await follow();
    }
  }, [query, again, router]);

  useEffect(() => {
    if (started.current) return; // React runs effects twice in development, and each run uses up the free quota
    started.current = true;
    void run();
  }, [run]);

  useEffect(() => {
    if (state === "stopped") return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [state]);

  const at = phase(log);
  return (
    <>
      <div className="lead short">
        <h1>{query}</h1>
        {end ? (
          <>
            <p className="headline"><b>{end.title}.</b> {end.text}</p>
            <p className="actions">
              <Link className="button" href="/">Look up another app</Link>
              <button type="button" className="quiet" onClick={() => void run()}>Try again</button>
            </p>
          </>
        ) : (
          <>
            <p className="headline">An agent is working this one out now.</p>
            <ol className="phases">
              {PHASES.map((name, i) => (
                <li key={name} className={i < at ? "past" : i === at ? "now" : undefined} aria-current={i === at ? "step" : undefined}>{name}</li>
              ))}
            </ol>
            <p className="clock" role="timer">
              {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
              <span>{words > 0 ? `${words.toLocaleString("en-GB")} words written so far.` : "Usually one to four minutes. You can close this tab and come back."}</span>
            </p>
          </>
        )}
      </div>
      <div className="body">
        <ol className="log" aria-live="polite">
          {log.map((p, i) => (
            <li key={i} className={`is-${p.t}`}>
              <Line p={p} />
            </li>
          ))}
          {!end && log.length === 0 && <li>Working out where its developer docs are.</li>}
        </ol>
      </div>
    </>
  );
}
