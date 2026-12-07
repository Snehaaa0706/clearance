"use client";
import { useId } from "react";
import type { Path, Stage, StageKey } from "@/lib/schema";
import { STAGE_LABEL, STAGES } from "@/lib/schema";
import { formatWait, formatWork, reach } from "@/lib/time";

const UNTIL: Record<StageKey, string> = {
  you: "until it works on your own account",
  pilot: "until your first customers can connect",
  everyone: "until any customer can connect",
};

/** Every wait on the way, in order. The same one twice is said once. */
function queue(waits: Stage[]) {
  const said = waits.map((s) => (s.reach === "closed" ? (s.waitText ?? "wait not published") : formatWait(s)));
  return said.length > 1 && new Set(said).size === 1 ? `${said.length} reviews, ${said[0]}${/not/.test(said[0]) ? "" : " each"}` : said.join(", then ");
}

/** The stretch of road that leads to a stage: your work in black, then their queue in stripes. */
function Leg({ to, on }: { to: Stage; on: boolean }) {
  const queue = to.reach === "closed" ? "wall" : to.waitBasis === "unknown" ? "wait open" : to.waitBasis === "none" ? "" : to.waitBasis === "estimate" ? "wait guess" : "wait";
  return (
    <span className={on ? "leg" : "leg off"} aria-hidden="true">
      {(to.workMinutes[1] > 0 || !queue) && <i className="work" />}
      {queue && <i className={queue} />}
    </span>
  );
}

/**
 * Two questions, one answer. The job decides which approval you need, and who has to connect
 * decides how far down the road you go.
 */
export function Planner({
  name,
  paths,
  path,
  until,
  pick,
  note,
  children,
}: {
  name: string;
  paths: Path[];
  path: Path;
  until: StageKey;
  pick: (path: string, until: StageKey) => void;
  /** What a stage takes. Left out where there is no room for it. */
  note?: (s: Stage) => React.ReactNode;
  children?: React.ReactNode;
}) {
  const id = useId();
  const far = STAGES.indexOf(until);
  const r = reach(path, until);
  const target = path.stages[far];
  return (
    <div className="plan">
      <div>
        {paths.length > 1 && (
          <fieldset className="jobs">
            <legend>What does your agent do in {name}?</legend>
            <div>
              {paths.map((p) => (
                <label key={p.key}>
                  <input type="radio" name={`${id}job`} checked={p.key === path.key} onChange={() => pick(p.key, until)} />
                  {p.goal}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <fieldset className="route">
          <legend>Who has to connect?</legend>
          <ol>
            {path.stages.map((s, i) => (
              <li key={s.key}>
                {i < 2 && <Leg to={path.stages[i + 1]} on={i < far} />}
                <label>
                  <input type="radio" name={`${id}who`} checked={i === far} onChange={() => pick(path.key, s.key)} />
                  <i className={`k dot ${s.key}`} aria-hidden="true" />
                  <span>{STAGE_LABEL[s.key]}</span>
                  <b className={reach(path, s.key).kind}>{reach(path, s.key).short}</b>
                </label>
                {note && <div>{note(s)}</div>}
              </li>
            ))}
          </ol>
        </fieldset>
      </div>

      <div className="answer">
        <p className={`board-sign ${r.kind}`} aria-live="polite">
          {r.kind === "known" && <span>{r.guess ? "Roughly" : "Up to"}</span>}
          <strong>{r.long}</strong>
          <span>{r.kind === "known" ? UNTIL[until] : r.kind === "closed" ? "unless you meet their bar" : "so ask before you promise a date"}</span>
        </p>
        <dl>
          <div>
            <dt><i className="k work" aria-hidden="true" />Your work</dt>
            <dd>{formatWork(r.work)}</dd>
          </div>
          <div>
            <dt><i className="k wait" aria-hidden="true" />Their queue</dt>
            <dd>{queue(r.waits) || formatWait(target)}</dd>
          </div>
          {target.limit && (
            <div>
              <dt>Limit</dt>
              <dd>{target.limit}</dd>
            </div>
          )}
        </dl>
        {children}
      </div>
    </div>
  );
}
