import { bareName, findInLibrary, slugify } from "./catalog";
import { DEFAULT_REDIRECT } from "./markdown";
import type { Guide } from "./schema";
import { STAGES } from "./schema";
import { asksFor } from "./steps";
import { getGuide, getRun } from "./store";
import { formatWork, reach, sayQueue, sayReach } from "./time";

/** A guide with the answers worked out, so the terminal and other tools do not do the sums again. */
export const forApi = (g: Guide) => ({
  ...g,
  redirect: DEFAULT_REDIRECT,
  steps: g.steps.map((s) => ({ ...s, paste: asksFor(s) })),
  answers: Object.fromEntries(
    g.paths.map((p) => [p.key, Object.fromEntries(STAGES.map((k) => [k, { time: sayReach(p, k), short: reach(p, k).short, work: formatWork(reach(p, k).work), queue: sayQueue(p, k) }]))]),
  ),
});

/** One line for a list. */
export const forList = (g: Guide) => ({
  name: g.name,
  slug: g.slug,
  checked: g.origin !== "agent",
  jobs: g.paths.map((p) => ({ key: p.key, goal: p.goal, first: sayReach(p, "pilot"), any: sayReach(p) })),
});

/** The guide for whatever someone typed, if there is one. Starts nothing. */
export async function findGuide(query: string) {
  const own = findInLibrary(query);
  if (own) return getGuide(own.slug);
  const key = slugify(bareName(query));
  const run = await getRun(key).catch(() => null);
  return getGuide(run?.state === "done" ? run.slug : key);
}
