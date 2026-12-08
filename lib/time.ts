import { STAGES, type Path, type Stage, type StageKey } from "./schema";

const DAY = 1440;

/** Hands-on time turned into calendar time. A half day of work rarely stays a half day. */
export function elapsed(minutes: number) {
  return minutes <= 240 ? minutes : minutes * 3;
}

export function formatWork([lo, hi]: [number, number]) {
  if (hi === 0) return "no extra work";
  const unit = (m: number) => {
    if (m < 60) return [m, "min"] as const;
    if (m < 480) return [Math.round((m / 60) * 2) / 2, "hr"] as const;
    return [Math.round((m / 480) * 2) / 2, m >= 720 ? "days" : "day"] as const;
  };
  const [a, ua] = unit(lo);
  const [b, ub] = unit(hi);
  if (lo === hi || lo === 0) return lo === hi ? `${b} ${ub}` : `up to ${b} ${ub}`;
  return ua === ub || (ua === "day" && ub === "days") ? `${a}–${b} ${ub}` : `${a} ${ua} – ${b} ${ub}`;
}

export function formatDays(days: number) {
  if (days <= 14) return `${days} ${days === 1 ? "day" : "days"}`;
  if (days < 70) return `${Math.round(days / 7)} weeks`;
  if (days % 7 === 0 && days <= 98) return `${days / 7} weeks`;
  return `${Math.round(days / 30)} months`;
}

export function formatWait(s: Stage) {
  if (s.reach === "closed") return "closed to most teams";
  if (s.waitBasis === "none") return s.waitText ?? "no wait";
  if (s.waitText) return s.waitText;
  if (s.waitBasis === "unknown" || s.waitDays === null) return "wait not published";
  return `up to ${formatDays(s.waitDays)}`;
}

const clock = (minutes: number): [string, string] => {
  if (minutes < 60) return [`${minutes} min`, `${minutes} minutes`];
  const h = Math.ceil(minutes / 30) / 2;
  return [`${h} hr`, h === 1 ? "1 hour" : `${h} hours`];
};

/**
 * How long until you reach a stage. Worked out here from the stages, never chosen by the model,
 * and always the longest case. One unknown wait on the way makes the whole answer unknown.
 */
export function reach(path: Pick<Path, "stages">, until: StageKey = "everyone") {
  const stages = path.stages.slice(0, STAGES.indexOf(until) + 1);
  const work = stages.reduce<[number, number]>(([lo, hi], s) => [lo + s.workMinutes[0], hi + s.workMinutes[1]], [0, 0]);
  const waits = stages.filter((s) => s.waitBasis !== "none");
  const base = { work, waits, guess: waits.some((s) => s.waitBasis === "estimate") };
  if (stages.some((s) => s.reach === "closed")) return { ...base, kind: "closed" as const, short: "Closed to most", long: "Closed to most teams" };
  if (stages.some((s) => s.waitBasis === "unknown")) return { ...base, kind: "unpublished" as const, short: "Not published", long: "No published wait" };
  const wait = waits.reduce((n, s) => n + (s.waitDays ?? 0), 0);
  const days = formatDays(Math.ceil(wait + elapsed(work[1]) / DAY));
  const [short, long] = !wait && work[1] <= 240 ? clock(work[1]) : [days, days];
  return { ...base, kind: "known" as const, short, long };
}

/** The same answer in a sentence: "up to 12 days", "roughly 7 weeks". */
export function sayReach(path: Pick<Path, "stages">, until?: StageKey) {
  const r = reach(path, until);
  return r.kind === "known" ? `${r.guess ? "roughly" : "up to"} ${r.short}` : r.kind === "closed" ? "closed to most teams" : "wait not published";
}

/** Every wait on the way, in order. The same one twice is said once. */
export function sayQueue(path: Pick<Path, "stages">, until: StageKey = "everyone") {
  const said = reach(path, until).waits.map((s) => (s.reach === "closed" ? (s.waitText ?? "wait not published") : formatWait(s)));
  if (!said.length) return formatWait(path.stages[STAGES.indexOf(until)]);
  return said.length > 1 && new Set(said).size === 1 ? `${said.length} reviews, ${said[0]}${/not/.test(said[0]) ? "" : " each"}` : said.join(", then ");
}

/** Lines for the track drawing. Positions are minutes since you started, longest case. */
export function timeline(path: Path) {
  let t = 0;
  return path.stages.map((s) => {
    const workEnd = t + elapsed(s.workMinutes[1]);
    const waitEnd = s.waitDays === null ? null : workEnd + s.waitDays * DAY;
    const row = { key: s.key, start: t, workEnd, waitEnd, stage: s };
    t = waitEnd ?? workEnd;
    return row;
  });
}
