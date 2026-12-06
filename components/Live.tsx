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
      return <><b>Writing</b> from {p.pages} pages. This can take a minute or two.</>;
    case "checking":
      return <><b>Checking</b> each fact against the pages it came from.</>;
    case "checked":
      return <><b>Confirmed</b> {p.confirmed} of {p.total} facts.{p.adjustments.length > 0 && ` Pulled back ${p.adjustments.length} ${p.adjustments.length === 1 ? "claim" : "claims"}.`}</>;
    default:
      return null;
  }
}

export function Live({ query, again }: { query: string; again: boolean }) {
  const router = useRouter();
  const [log, setLog] = useState<Progress[]>([]);
  const [seconds, setSeconds] = useState(0);
  const [state, setState] = useState<"running" | "stopped">("running");
  const [end, setEnd] = useState<{ title: string; text: string } | null>(null);
  const started = useRef(false);

  const run = useCallback(async () => {
    setLog([]);
    setEnd(null);
    setSeconds(0);
    setState("running");
    const stop = (title: string, text: string) => {
      setEnd({ title, text });
      setState("stopped");
    };
    try {
      const res = await fetch("/api/investigate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query, again }),
      });
      if (!res.headers.get("content-type")?.includes("ndjson")) {
        const j = (await res.json()) as { slug?: string; error?: string };
        return j.slug ? router.replace(`/g/${j.slug}`) : stop("Live research is not available", j.error ?? "Unknown error.");
      }
      const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      let finished = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const l of lines) {
          if (!l) continue;
          const p = JSON.parse(l) as Progress;
          if (p.t === "done") {
            finished = true;
            router.replace(`/g/${p.slug}`);
          } else if (p.t === "none") {
            finished = true;
            stop("There is no guide to write", [p.reason, p.instead].filter(Boolean).join(" "));
          } else if (p.t === "error") {
            finished = true;
            stop("This one did not finish", p.message);
          } else setLog((x) => [...x, p]);
        }
      }
      if (!finished) stop("The connection dropped", "Nothing was saved. Try again.");
    } catch {
      stop("The connection dropped", "Nothing was saved. Try again.");
    }
  }, [query, again, router]);

  useEffect(() => {
    if (started.current) return; // React runs effects twice in development, and each run costs money
    started.current = true;
    void run();
  }, [run]);

  useEffect(() => {
    if (state !== "running") return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [state]);

  return (
    <>
      <p className="clock" role="timer">
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        <span>{state === "running" ? "It gives up after about four and a half minutes. Keep this tab open." : "Stopped."}</span>
      </p>
      <ol className="log" aria-live="polite">
        {log.map((p, i) => (
          <li key={i} className={p.t}>
            <Line p={p} />
          </li>
        ))}
        {state === "running" && log.length === 0 && <li>Working out where its developer docs are.</li>}
      </ol>
      {end && (
        <div className="trap">
          <h2>{end.title}</h2>
          <p>{end.text}</p>
          <p className="actions">
            <button type="button" className="quiet" onClick={() => void run()}>Try again</button>
            <Link href="/">Back to the library</Link>
          </p>
        </div>
      )}
    </>
  );
}
