import type { Path } from "@/lib/schema";
import { STAGE_LABEL } from "@/lib/schema";
import { timeline } from "@/lib/time";

/**
 * Calendar time from zero to "any customer", longest case, on a log scale.
 * Solid is work you do. Stripes are someone else's queue.
 */

const MIN = 5;
const MAX = 60 * 24 * 130;
export const TICKS: [number, string][] = [
  [10, "10 min"],
  [60, "1 hour"],
  [1440, "1 day"],
  [1440 * 7, "1 week"],
  [1440 * 30, "1 month"],
  [1440 * 90, "3 months"],
];

export const x = (minutes: number) => {
  const m = Math.min(Math.max(minutes, MIN), MAX);
  return (Math.log(m / MIN) / Math.log(MAX / MIN)) * 100;
};

export function Axis() {
  return (
    <div className="axis" aria-hidden="true">
      {TICKS.map(([m, label]) => (
        <span key={m} style={{ left: `${x(m)}%` }}>
          {label}
        </span>
      ))}
    </div>
  );
}

export function Track({ path, tall }: { path: Path; tall?: boolean }) {
  const rows = timeline(path);
  let stopped = false;
  const marks: React.ReactNode[] = [];
  const bars: React.ReactNode[] = [];

  for (const r of rows) {
    if (stopped) break;
    if (r.stage.reach === "closed") {
      bars.push(<i key={r.key + "x"} className="wall" style={{ left: `${x(r.start)}%` }} />);
      stopped = true;
      break;
    }
    if (r.workEnd > r.start) {
      bars.push(<i key={r.key + "w"} className="work" style={{ left: `${x(r.start)}%`, width: `${x(r.workEnd) - x(r.start)}%` }} />);
    }
    if (r.waitEnd === null) {
      bars.push(<i key={r.key + "u"} className="wait open" style={{ left: `${x(r.workEnd)}%`, right: 0 }} />);
      stopped = true;
      break;
    }
    if (r.waitEnd > r.workEnd) {
      bars.push(
        <i
          key={r.key + "q"}
          className={r.stage.waitBasis === "estimate" ? "wait guess" : "wait"}
          style={{ left: `${x(r.workEnd)}%`, width: `${x(r.waitEnd) - x(r.workEnd)}%` }}
        />,
      );
    }
    marks.push(<b key={r.key} title={STAGE_LABEL[r.key]} style={{ left: `${x(Math.max(r.waitEnd, MIN * 1.6))}%` }} className={r.key} />);
  }
  return (
    <div className={tall ? "track tall" : "track"} aria-hidden="true">
      {TICKS.map(([m]) => (
        <s key={m} style={{ left: `${x(m)}%` }} />
      ))}
      {bars}
      {marks}
    </div>
  );
}

export function TrackKey() {
  return (
    <p className="track-key">
      <span><i className="k work" /> your work</span>
      <span><i className="k wait" /> their queue</span>
      <span><i className="k wait open" /> no time published</span>
      <span><i className="k dot" /> stage reached</span>
      <span><i className="k wall" /> closed to most teams</span>
      <span>Each gridline is a much longer step than the last</span>
    </p>
  );
}
