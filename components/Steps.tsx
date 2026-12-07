"use client";
import { useState } from "react";
import type { Guide, Path, StageKey, Step } from "@/lib/schema";
import { STAGE_LABEL, STAGES } from "@/lib/schema";
import { deepLink } from "@/lib/verify";
import { Value } from "./Copy";

const WHO = [
  ["all", "All"],
  ["you", "You"],
  ["agent", "Your agent"],
] as const;

export const stepId = (s: Step) => `${s.stage}:${s.title}`;

/** Steps that point at the drafts below should take you there. */
function How({ text }: { text: string }) {
  const [before, ...after] = text.split("Text to paste");
  return after.length ? <>{before}<a href="#kit">Text to paste</a>{after.join("Text to paste")}</> : <>{text}</>;
}

/** The address without the parts nobody reads, and an ellipsis if it is still too long. */
function short(url: string) {
  const u = new URL(url);
  const text = u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/$/, "");
  return text.length > 60 ? `${text.slice(0, 59)}…` : text;
}

/** One step is open at a time, the one you are on. The rest are a list you can read at a glance. */
export function Steps({
  g,
  path,
  until,
  redirect,
  done,
  tick,
  toEnd,
  refs,
}: {
  g: Guide;
  path: Path;
  until: StageKey;
  redirect: string;
  done: string[];
  tick: (id: string) => void;
  toEnd: () => void;
  refs: (ids: string[]) => React.ReactNode;
}) {
  const [who, setWho] = useState<(typeof WHO)[number][0]>("all");
  const [all, setAll] = useState(false);
  const [opened, setOpened] = useState<Record<string, boolean>>({});

  const onPath = g.steps.filter((s) => !s.paths || s.paths.includes(path.key));
  const steps = onPath.filter((s) => STAGES.indexOf(s.stage) <= STAGES.indexOf(until));
  const later = onPath.length - steps.length;
  const next = steps.find((s) => !done.includes(stepId(s)));
  const shown = steps.filter((s) => who === "all" || s.owner === who);

  /** What this step asks you to paste. Only while setting up, which is when forms ask for it. */
  const values = (s: Step) => {
    if (s.owner !== "you" || s.stage !== "you") return [];
    const text = `${s.title} ${s.how}`;
    return [
      /redirect|callback/i.test(text) && ["Redirect URI", redirect],
      /\bscopes?\b|\bpermissions?\b/i.test(text) && path.scopes.length > 0 && ["Scopes", path.scopes.join(" ")],
    ].filter((v): v is string[] => !!v);
  };
  /** With no screen to open, the next best link is the line the step is based on. */
  const rule = (s: Step) => g.facts.find((f) => s.facts.includes(f.id) && f.from === "page" && f.status === "official");

  return (
    <>
      <div className="bar">
        <div className="switch" role="group" aria-label="Whose steps to show">
          {WHO.map(([k, label]) => (
            <button type="button" key={k} aria-pressed={who === k} onClick={() => setWho(k)}>
              {label} {k === "all" ? steps.length : steps.filter((s) => s.owner === k).length}
            </button>
          ))}
        </div>
        <button type="button" className="plain" onClick={() => (setAll(!all), setOpened({}))}>
          {all ? "Close all" : "Open all"}
        </button>
      </div>
      <ol className="steps">
        {shown.map((s, i) => {
          const id = stepId(s);
          const isDone = done.includes(id);
          const isOpen = opened[id] ?? (all || s === next);
          const link = !s.url && rule(s);
          return (
            <li key={id}>
              {(i === 0 || shown[i - 1].stage !== s.stage) && (
                <h3 className="until"><i className={`k dot ${s.stage}`} aria-hidden="true" />To reach {STAGE_LABEL[s.stage].toLowerCase()}</h3>
              )}
              <div className={["step", s.owner, isDone && "done", s === next && "next"].filter(Boolean).join(" ")}>
                <input
                  type="checkbox"
                  aria-label={`Done: ${s.title}`}
                  checked={isDone}
                  onChange={() => {
                    tick(id);
                    setOpened({});
                  }}
                />
                <details open={isOpen} onToggle={(e) => e.currentTarget.open !== isOpen && setOpened({ ...opened, [id]: e.currentTarget.open })}>
                  <summary>
                    <span>{steps.indexOf(s) + 1}. {s.title}</span>
                    <span className={`owner ${s.owner}`}>{s.owner === "agent" ? "Agent" : s.owner === "you" ? "You" : g.name}</span>
                  </summary>
                  <p>
                    <How text={s.how} /> {refs(s.facts)}
                  </p>
                  {values(s).map(([label, text]) => <Value key={label} label={label} text={text} />)}
                  {s.url && <p><a className="go" href={s.url} target="_blank" rel="noreferrer">Open {short(s.url)}</a></p>}
                  {link && <p><a href={deepLink(link)} target="_blank" rel="noreferrer">Read the rule at {new URL(link.url).hostname.replace(/^www\./, "")}</a></p>}
                  <dl>
                    <div><dt>Done when</dt><dd>{s.done}</dd></div>
                    {s.why && <div><dt>Why not an agent</dt><dd>{s.why}</dd></div>}
                  </dl>
                </details>
              </div>
            </li>
          );
        })}
      </ol>
      {later > 0 && (
        <p className="later">
          {later} more {later === 1 ? "step" : "steps"} to reach any customer. <button type="button" className="plain" onClick={toEnd}>Show them</button>
        </p>
      )}
    </>
  );
}
