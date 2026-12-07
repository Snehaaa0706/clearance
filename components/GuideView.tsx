"use client";
import { useEffect, useMemo, useState } from "react";
import type { Fact, Guide, Step } from "@/lib/schema";
import { STAGE_LABEL } from "@/lib/schema";
import { formatWait, formatWork } from "@/lib/time";
import { deepLink } from "@/lib/verify";
import { Both } from "./Both";
import { Warning } from "./Marks";
import { Axis, Track, TrackKey } from "./Track";

const STATUS: Record<Fact["status"], string> = {
  tested: "Tested",
  official: "Provider source",
  third_party: "Third-party source",
  unconfirmed: "Not confirmed",
};

const FIELDS = [
  ["app", "Your product's name", "Acme Agent"],
  ["site", "Your website", "https://acme.example"],
  ["email", "Contact email", "dev@acme.example"],
  ["what", "What it does, as a verb", "summarise support tickets"],
  ["redirect", "Redirect URI", ""],
] as const;

/** Reads and writes are wrapped because storage can be blocked. Losing a tick is fine. */
function remember<T>(key: string, value?: T): T | null {
  try {
    if (value === undefined) return JSON.parse(localStorage.getItem(key) ?? "null");
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
  return null;
}

function Copy({ text, children }: { text: string | (() => string | Promise<string>); children: React.ReactNode }) {
  const [state, set] = useState<"" | "Copied" | "Could not copy">("");
  return (
    <button
      type="button"
      className="quiet"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(typeof text === "string" ? text : await text());
          set("Copied");
        } catch {
          set("Could not copy");
        }
        setTimeout(() => set(""), 1800);
      }}
    >
      <span aria-live="polite">{state || children}</span>
    </button>
  );
}

/** Steps that point at the drafts below should take you there. */
function How({ text }: { text: string }) {
  const [before, ...after] = text.split("Text to paste");
  return after.length ? <>{before}<a href="#kit">Text to paste</a>{after.join("Text to paste")}</> : <>{text}</>;
}

const WHO = [
  ["all", "All steps"],
  ["you", "For you"],
  ["agent", "For your agent"],
] as const;

/** The address without the parts nobody reads, and an ellipsis if it is still too long. */
function short(url: string) {
  const u = new URL(url);
  const text = u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/$/, "");
  return text.length > 56 ? `${text.slice(0, 55)}…` : text;
}

export function GuideView({ g, startPath, redirect, intro, made }: { g: Guide; startPath?: string; redirect: string; intro: React.ReactNode; made?: React.ReactNode }) {
  const [who, setWho] = useState<(typeof WHO)[number][0]>("all");
  const [pathKey, setPath] = useState(g.paths.find((p) => p.key === startPath)?.key ?? g.paths[0].key);
  const [done, setDone] = useState<string[]>([]);
  const [mine, setMine] = useState<Record<string, string>>({ redirect });
  useEffect(() => {
    setDone(remember<string[]>(`done:${g.slug}`) ?? []);
    setMine((m) => ({ ...m, ...(remember<Record<string, string>>("mine") ?? {}) }));
  }, [g.slug]);

  const path = g.paths.find((p) => p.key === pathKey)!;
  const steps = useMemo(() => g.steps.filter((s) => !s.paths || s.paths.includes(pathKey)), [g.steps, pathKey]);
  const id = (s: Step) => `${s.stage}:${s.title}`;
  const next = steps.find((s) => !done.includes(id(s)));
  const number = new Map(g.facts.map((f, i) => [f.id, i + 1]));
  const needs = (g.needs ?? []).filter((n) => !n.paths || n.paths.includes(pathKey));
  const shown = steps.filter((s) => who === "all" || s.owner === who);
  const finished = steps.filter((s) => done.includes(id(s))).length;
  const bad = g.facts.filter((f) => f.status === "unconfirmed").length;

  const choose = (k: string) => {
    setPath(k);
    const u = new URL(location.href);
    u.searchParams.set("path", k);
    history.replaceState(null, "", u);
  };
  const tick = (s: Step) => {
    const d = done.includes(id(s)) ? done.filter((x) => x !== id(s)) : [...done, id(s)];
    setDone(d);
    remember(`done:${g.slug}`, d);
  };
  /** With no screen to open, the next best link is the line the step is based on. */
  const source = (s: Step) => g.facts.find((f) => s.facts.includes(f.id) && f.from === "page" && f.status === "official");
  const fill = (t: string) => t.replace(/\{\{(\w+)\}\}/g, (all, k) => mine[k]?.trim() || all);

  const Refs = ({ ids }: { ids: string[] }) =>
    ids.length ? (
      <span className="refs">
        {ids.map((i) => {
          const f = g.facts.find((x) => x.id === i);
          return f ? (
            <a key={i} href={`#${i}`} className={f.status} title={`${STATUS[f.status]}: ${f.claim}`} aria-label={`Source ${number.get(i)}`}>
              {number.get(i)}
            </a>
          ) : null;
        })}
      </span>
    ) : null;

  return (
    <>
      <div className="lead">
        {intro}
        <div className="actions">
          <a className="button" href="#steps">Start with step 1</a>
          {g.portal && <a className="quiet" href={g.portal} target="_blank" rel="noreferrer">Open the {g.name} developer page</a>}
          <Copy
            text={() =>
              `Read ${location.origin}/g/${g.slug}/guide.md and help me set up our ${g.name} OAuth app.\nWe are on the path "${path.goal}".\nDo the steps marked AGENT. Stop and ask me at every step marked YOU. Do not accept terms, pay for anything, submit a form or ask me for a client secret.`
            }
          >
            Copy a prompt for your agent
          </Copy>
          <Copy text={() => location.href}>Copy link</Copy>
          <Copy text={async () => (await fetch(`/g/${g.slug}/guide.md`)).text()}>Copy as Markdown</Copy>
        </div>
      </div>

      <section className="sign time" aria-labelledby="time">
        <h2 id="time">{g.paths.length > 1 ? "How long until customers can connect? It depends on the job." : "How long until customers can connect?"}</h2>
        {g.paths.length > 1 ? (
          <fieldset className="paths">
            <legend className="hide">What your agent has to do</legend>
            {g.paths.map((p) => (
              <label key={p.key}>
                <input type="radio" name="path" checked={p.key === pathKey} onChange={() => choose(p.key)} />
                <span>{p.goal}</span>
                <Both path={p} />
              </label>
            ))}
          </fieldset>
        ) : (
          <div className="alone"><Both path={path} /></div>
        )}
        <div className="scroll">
          <Axis />
          <Track path={path} tall />
        </div>
        <TrackKey />
        <ol className="stages">
          {path.stages.map((s) => (
            <li key={s.key} className={s.reach}>
              <h3>
                <i className={`k dot ${s.key}`} aria-hidden="true" />
                {STAGE_LABEL[s.key]}
              </h3>
              <p className="figures">
                {s.reach === "closed" ? (
                  <>
                    <span>Closed to most teams</span>
                    <span>If you qualify: {formatWork(s.workMinutes)} of work, {s.waitText ?? "wait not published"}</span>
                  </>
                ) : (
                  <>
                    <span>{formatWork(s.workMinutes)}</span>
                    <span className={s.waitBasis === "none" ? undefined : "queue"}>{formatWait(s)}</span>
                  </>
                )}
              </p>
              <p>
                {s.summary} <Refs ids={s.facts} />
              </p>
              {s.limit && <p className="limit">{s.limit}</p>}
            </li>
          ))}
        </ol>
        <p className="small">
          Work times are our estimates. {path.scopes.length > 0 && <>Scopes on this path: {path.scopes.map((s, i) => <span key={s}>{i > 0 && ", "}<code>{s}</code></span>)}.</>}
        </p>
      </section>

      <div className="body cols">
        <div>
          {g.trap && (
            <section className="trap" id="trap">
              <Warning />
              <h2>What catches people</h2>
              <p>
                {g.trap} <Refs ids={g.trapFacts} />
              </p>
            </section>
          )}

          <section aria-labelledby="before">
            <h2 id="before">Before you start</h2>
            <h3>Do you need your own app?</h3>
            {g.skip && (
              <p>
                <strong>Maybe not.</strong> {g.skip.text} <Refs ids={g.skip.facts} />
              </p>
            )}
            <p>
              {g.composioManaged === true && (
                <>Composio already runs an app for {g.name} that you can use in production. Register your own if you want your name on the consent screen, scopes theirs does not ask for, or a rate limit you do not share.</>
              )}
              {g.composioManaged === false && <>We did not find a Composio-managed app for {g.name}, so to use OAuth you register your own and add it as a custom auth config.</>}
              {g.composioManaged === null && <>Composio manages an app with a similar name, so it may cover {g.name}. Check the directory before you register your own.</>}{" "}
              <a href="https://docs.composio.dev/toolkits/managed-auth">Composio&rsquo;s directory</a>, read on 7 December 2026.
            </p>
            {needs.length > 0 && (
              <>
                <h3>Have these ready</h3>
                <ul className="needs">
                  {needs.map((n) => (
                    <li key={n.what}>
                      {n.what}. <Refs ids={n.facts} /> {n.cost && <b>{n.cost}</b>}
                    </li>
                  ))}
                </ul>
                {!needs.some((n) => n.cost) && <p className="small">We found no charge on the pages we read.</p>}
              </>
            )}
          </section>

          <section aria-labelledby="steps">
            <h2 id="steps">What to do</h2>
            <p className="small">Ticks are saved in this browser only.</p>
            <div className="switch who" role="group" aria-label="Show">
              {WHO.map(([k, label]) => (
                <button type="button" key={k} aria-pressed={who === k} onClick={() => setWho(k)}>
                  {label} ({k === "all" ? steps.length : steps.filter((s) => s.owner === k).length})
                </button>
              ))}
            </div>
            <ol className="steps">
              {shown.map((s, i) => (
                <li key={id(s)}>
                  {(i === 0 || shown[i - 1].stage !== s.stage) && (
                    <h3 className="until"><i className={`k dot ${s.stage}`} aria-hidden="true" />To reach {STAGE_LABEL[s.stage].toLowerCase()}</h3>
                  )}
                  <div className={["step", s.owner, done.includes(id(s)) && "done", s === next && "next"].filter(Boolean).join(" ")}>
                    <label>
                      <input type="checkbox" checked={done.includes(id(s))} onChange={() => tick(s)} />
                      <span>{s.title}</span>
                    </label>
                    <span className={`owner ${s.owner}`}>{s.owner === "agent" ? "Agent" : s.owner === "you" ? "You" : g.name}</span>
                    <div>
                      {s === next && <p className="here">{finished ? "Next" : "Start here"}</p>}
                      <p>
                        <How text={s.how} /> <Refs ids={s.facts} />
                      </p>
                      {s.url ? (
                        <p>
                          <a href={s.url}>{short(s.url)}</a>
                        </p>
                      ) : (
                        source(s) && <p><a href={deepLink(source(s)!)}>Read the rule at {new URL(source(s)!.url).hostname.replace(/^www\./, "")}</a></p>
                      )}
                      {s.why && <p className="small">Not one for an agent. {s.why}</p>}
                      <p className="small">
                        <b>Done when:</b> {s.done}
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {g.stuck.length > 0 && (
            <section aria-labelledby="stuck">
              <h2 id="stuck">If you get stuck</h2>
              <dl className="stuck">
                {g.stuck.map((s) => (
                  <div key={s.when}>
                    <dt>{s.when}</dt>
                    <dd>
                      {s.then} <Refs ids={s.facts} />
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {g.kit.length > 0 && (
            <section aria-labelledby="kit">
              <h2 id="kit">Text to paste</h2>
              <p className="small">Fill these in once. They stay in this browser and carry over to other guides.</p>
              <div className="mine">
                {FIELDS.map(([k, label, hint]) => (
                  <label key={k}>
                    {label}
                    <input
                      value={mine[k] ?? ""}
                      placeholder={hint}
                      onChange={(e) => {
                        const m = { ...mine, [k]: e.target.value };
                        setMine(m);
                        remember("mine", m);
                      }}
                    />
                  </label>
                ))}
              </div>
              {g.kit.map((k) => (
                <div className="kit" key={k.label}>
                  <h3>{k.label}</h3>
                  <Copy text={fill(k.body)}>Copy</Copy>
                  <pre>{fill(k.body)}</pre>
                </div>
              ))}
              <p className="small">The redirect URI shown is Composio&rsquo;s. Change it if you run the OAuth flow yourself.</p>
            </section>
          )}

          {g.unknowns.length > 0 && (
            <section aria-labelledby="unknown">
              <h2 id="unknown">What we could not confirm</h2>
              <dl className="stuck">
                {g.unknowns.map((u) => (
                  <div key={u.question}>
                    <dt>{u.question}</dt>
                    <dd>
                      {u.matters} <b>{u.ask}</b>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          <section aria-labelledby="evidence">
            <h2 id="evidence">Evidence</h2>
            <p className="small">
              {bad === 0 ? `All ${g.facts.length} facts confirmed.` : `${g.facts.length - bad} of ${g.facts.length} facts confirmed.`} Links open at the exact line in most browsers. <a href="/evidence">What the labels mean</a>
            </p>
            <ol className="facts">
              {g.facts.map((f) => (
                <li key={f.id} id={f.id} className={f.status}>
                  <p>{f.claim}</p>
                  <p className="small">
                    <b>{STATUS[f.status]}</b>, {f.checkedOn}. <a href={deepLink(f)}>{new URL(f.url).hostname.replace(/^www\./, "")}</a>
                    {f.note && <> {f.note}</>}
                  </p>
                </li>
              ))}
            </ol>
          </section>
          {made}
        </div>

        <aside className="side" aria-label="On this page">
          <div>
            <p>{finished} of {steps.length} steps done</p>
            <div className="meter"><i style={{ width: `${(finished / steps.length) * 100}%` }} /></div>
            <ul>
              {[
                ["#time", "How long it takes"],
                g.trap && ["#trap", "What catches people"],
                ["#before", "Before you start"],
                ["#steps", "What to do"],
                g.stuck.length && ["#stuck", "If you get stuck"],
                g.kit.length && ["#kit", "Text to paste"],
                g.unknowns.length && ["#unknown", "What we could not confirm"],
                ["#evidence", "Evidence"],
                made && ["#made", "How this was made"],
              ]
                .filter((x): x is string[] => !!x)
                .map(([href, label]) => (
                  <li key={href}><a href={href}>{label}</a></li>
                ))}
            </ul>
          </div>
        </aside>
      </div>
    </>
  );
}
