import { STAGES, type Guide, type Path, type Stage, type StageKey } from "./schema";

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

export type Band = "today" | "days" | "weeks" | "months" | "unpublished" | "closed";

export const BAND_LABEL: Record<Band, string> = {
  today: "Same day",
  days: "Days",
  weeks: "Weeks",
  months: "Months",
  unpublished: "Wait unpublished",
  closed: "Closed to most",
};

const RANK: Band[] = ["today", "days", "weeks", "months", "unpublished", "closed"];

/**
 * How long until you reach a stage. Worked out here from the stages, never chosen by the model,
 * and always the longest case.
 */
export function band(path: Path, until: StageKey = "everyone"): Band {
  const stages = path.stages.slice(0, STAGES.indexOf(until) + 1);
  if (stages.some((s) => s.reach === "closed")) return "closed";
  if (stages.some((s) => s.waitBasis === "unknown")) return "unpublished";
  const wait = stages.reduce((n, s) => n + (s.waitDays ?? 0), 0);
  const work = stages.reduce((n, s) => n + s.workMinutes[1], 0);
  const days = wait + elapsed(work) / DAY;
  if (days <= 1 && stages.at(-1)!.waitBasis === "none") return "today";
  if (days <= 14) return "days";
  if (days <= 70) return "weeks";
  return "months";
}

export function easiestPath(g: Guide) {
  return [...g.paths].sort((a, b) => RANK.indexOf(band(a)) - RANK.indexOf(band(b)))[0];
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
