"use client";
import { useEffect, useState } from "react";
import type { Fact, Guide, StageKey } from "@/lib/schema";
import { STAGES } from "@/lib/schema";
import { deepLink } from "@/lib/verify";
import { Copy, Value } from "./Copy";
import { Warning } from "./Marks";
import { Planner } from "./Planner";
import { stepId, Steps } from "./Steps";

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

const GOAL: Record<StageKey, string> = {
  you: "We only need it to work on our own account for now.",
  pilot: "We want our first few customers to be able to connect.",
  everyone: "We want any customer to be able to connect.",
};

export function GuideView({
  g,
  startPath,
  startUntil,
  redirect,
  intro,
  made,
}: {
  g: Guide;
  startPath?: string;
  startUntil: StageKey;
  redirect: string;
  intro: React.ReactNode;
  made?: React.ReactNode;
}) {
  const [[pathKey, until], setPick] = useState<[string, StageKey]>([g.paths.find((p) => p.key === startPath)?.key ?? g.paths[0].key, startUntil]);
  const [done, setDone] = useState<string[]>([]);
  const [mine, setMine] = useState<Record<string, string>>({ redirect });
  useEffect(() => {
    setDone(remember<string[]>(`done:${g.slug}`) ?? []);
    setMine((m) => ({ ...m, ...(remember<Record<string, string>>("mine") ?? {}) }));
  }, [g.slug]);

  const path = g.paths.find((p) => p.key === pathKey)!;
  const steps = g.steps.filter((s) => (!s.paths || s.paths.includes(pathKey)) && STAGES.indexOf(s.stage) <= STAGES.indexOf(until));
  const number = new Map(g.facts.map((f, i) => [f.id, i + 1]));
  const everything = (g.needs ?? []).filter((n) => !n.paths || n.paths.includes(pathKey));
  const needs = everything.filter((n) => STAGES.indexOf(n.stage ?? "you") <= STAGES.indexOf(until));
  const later = everything.length - needs.length;
  const finished = steps.filter((s) => done.includes(stepId(s))).length;
  const bad = g.facts.filter((f) => f.status === "unconfirmed").length;
  const file = `/g/${g.slug}/guide.md?path=${pathKey}&for=${until}`;

  /** The choice is in the address, so a link opens on the same answer. */
  const pick = (p: string, u: StageKey) => {
    setPick([p, u]);
    const url = new URL(location.href);
    url.searchParams.set("path", p);
    url.searchParams.set("for", u);
    history.replaceState(null, "", url);
  };
  const tick = (id: string) => {
    const d = done.includes(id) ? done.filter((x) => x !== id) : [...done, id];
    setDone(d);
    remember(`done:${g.slug}`, d);
  };
  const fill = (t: string) => t.replace(/\{\{(\w+)\}\}/g, (all, k) => mine[k]?.trim() || all);

  const refs = (ids: string[]) =>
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
          {g.portal && <a className="quiet" href={g.portal} target="_blank" rel="noreferrer">Open the {g.name} developer page</a>}
          <Copy
            text={() =>
              `Read ${location.origin}${file} and help me set up our ${g.name} OAuth app.\nWhat it does there: ${path.goal}. ${GOAL[until]}\nDo the steps marked AGENT. Stop and ask me at every step marked YOU. Do not accept terms, pay for anything, submit a form or ask me for a client secret.`
            }
          >
            Copy a prompt for your agent
          </Copy>
          <Copy text={async () => (await fetch(file)).text()}>Copy as Markdown</Copy>
          <Copy text={() => location.href}>Copy link</Copy>
          <a href={`/api/guides/${g.slug}`}>JSON</a>
        </div>
      </div>

      <section className="sign time" id="time" aria-label="How long it takes">
        <Planner
          name={g.name}
          paths={g.paths}
          path={path}
          until={until}
          pick={pick}
          note={(s) => <p>{s.summary} {refs(s.facts)}</p>}
        >
          {path.scopes.length > 0 && <Value label="Scopes" text={path.scopes.join(" ")} />}
          <a className="button" href="#steps">See the {steps.length} steps</a>
          <p className="small">Work times are our estimates. Queue times are the longest the provider publishes, unless the answer says roughly.</p>
        </Planner>
      </section>

      <div className="body cols">
        <div>
          {g.trap && (
            <section className="trap" id="trap">
              <Warning />
              <h2>What catches people</h2>
              <p>
                {g.trap} {refs(g.trapFacts)}
              </p>
            </section>
          )}

          <section aria-labelledby="before">
            <h2 id="before">Before you start</h2>
            <h3>Do you need your own app?</h3>
            {g.skip && (
              <p>
                <strong>Maybe not.</strong> {g.skip.text} {refs(g.skip.facts)}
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
            {everything.length > 0 && (
              <>
                <h3>Have these ready</h3>
                <ul className="needs">
                  {needs.map((n) => (
                    <li key={n.what}>
                      <label>
                        <input type="checkbox" checked={done.includes(`need:${n.what}`)} onChange={() => tick(`need:${n.what}`)} />
                        <span>{n.what}.</span>
                      </label>{" "}
                      {refs(n.facts)} {n.cost && <b>{n.cost}</b>}
                    </li>
                  ))}
                </ul>
                <p className="small">
                  {later > 0 && <>{needs.length ? `${later} more` : `Nothing special yet. ${later}`} {later === 1 ? "thing" : "things"} to have ready if you want to reach any customer. <button type="button" className="plain" onClick={() => pick(pathKey, "everyone")}>Show {later === 1 ? "it" : "them"}</button></>}
                  {!later && !needs.some((n) => n.cost) && "We found no charge on the pages we read."}
                </p>
              </>
            )}
          </section>

          <section aria-labelledby="steps">
            <h2 id="steps">What to do</h2>
            <p className="small">Tick a step and the next one opens. Ticks stay in this browser. {g.paths.length > 1 && <>These steps are for: {path.goal}. <a href="#time">Change</a></>}</p>
            <Steps g={g} path={path} until={until} redirect={mine.redirect?.trim() || redirect} done={done} tick={tick} toEnd={() => pick(pathKey, "everyone")} refs={refs} />
          </section>

          {g.stuck.length > 0 && (
            <section aria-labelledby="stuck">
              <h2 id="stuck">If you get stuck</h2>
              <dl className="stuck">
                {g.stuck.map((s) => (
                  <div key={s.when}>
                    <dt>{s.when}</dt>
                    <dd>
                      {s.then} {refs(s.facts)}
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
                  <pre>{fill(k.body).split(/(\{\{\w+\}\})/).map((t, i) => (i % 2 ? <mark key={i}>{t}</mark> : t))}</pre>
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
            <Value label="In your terminal" text={`node clearance.mjs ${g.slug}${path === g.paths[0] ? "" : ` --job ${path.key}`}${until === "everyone" ? "" : ` --for ${until === "pilot" ? "first" : "you"}`}`} />
            <p className="small"><a href="/#cli">Get the file</a></p>
          </div>
        </aside>
      </div>
    </>
  );
}
