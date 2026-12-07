import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Progress } from "./agent";
import { withFinish } from "./finish";
import { Guide } from "./schema";
import { withoutPromises } from "./verify";
import { library } from "./library";

/** Generated guides live in Redis when it is configured, and in .data/ when you run it locally. */

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const dir = path.join(process.cwd(), ".data");
const SLUG = /^[a-z0-9-]{1,60}$/;

async function redis<T>(...command: (string | number)[]): Promise<T> {
  const res = await fetch(url!, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Storage answered ${res.status}`);
  return ((await res.json()) as { result: T }).result;
}

const useRedis = () => Boolean(url && token);
export const canPersist = () => useRedis() || !process.env.VERCEL;

export async function getGuide(slug: string): Promise<Guide | null> {
  if (!SLUG.test(slug)) return null;
  const own = library.find((g) => g.slug === slug);
  if (own) return withFinish(own);
  try {
    const raw = useRedis() ? await redis<string | null>("GET", `guide:${slug}`) : await readFile(path.join(dir, `${slug}.json`), "utf8");
    if (!raw) return null;
    const g = Guide.parse(JSON.parse(raw));
    return withFinish({ ...g, ...withoutPromises(g) });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error("read failed", slug, e);
    return null;
  }
}

export async function saveGuide(g: Guide) {
  const body = JSON.stringify(g);
  if (useRedis()) {
    await redis("SET", `guide:${g.slug}`, body);
    await redis("ZADD", "guides", Date.now(), g.slug);
    return;
  }
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, `${g.slug}.json`), body);
}

export async function recentGuides(limit = 12): Promise<Guide[]> {
  try {
    const slugs = useRedis()
      ? await redis<string[]>("ZRANGE", "guides", 0, limit - 1, "REV")
      : (await readdir(dir)).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).slice(0, limit);
    return (await Promise.all(slugs.map(getGuide))).filter((g): g is Guide => g !== null && g.origin === "agent");
  } catch {
    return [];
  }
}

/**
 * What became of a question. The job belongs to the server, not to the tab that started it,
 * so a dropped connection or a reload can pick it up again.
 */
export type Run =
  | { state: "running"; log: Progress[]; words: number }
  | { state: "done"; slug: string }
  | { state: "none"; reason: string; instead?: string }
  | { state: "error"; message: string };

const runs = new Map<string, { run: Run; until: number }>();

export async function setRun(key: string, run: Run, seconds: number) {
  if (useRedis()) await redis("SET", `run:${key}`, JSON.stringify(run), "EX", seconds);
  else runs.set(key, { run, until: Date.now() + seconds * 1000 });
}

export async function getRun(key: string): Promise<Run | null> {
  if (useRedis()) {
    const raw = await redis<string | null>("GET", `run:${key}`);
    return raw ? (JSON.parse(raw) as Run) : null;
  }
  const row = runs.get(key);
  return row && row.until > Date.now() ? row.run : null;
}

const memory = new Map<string, { n: number; until: number }>();

/** Counts a use against a limit. Returns false when it is used up. */
export async function take(key: string, limit: number, seconds: number) {
  if (useRedis()) {
    const n = await redis<number>("INCR", `limit:${key}`);
    if (n === 1) await redis("EXPIRE", `limit:${key}`, seconds);
    return n <= limit;
  }
  const now = Date.now();
  const row = memory.get(key);
  if (!row || row.until < now) {
    memory.set(key, { n: 1, until: now + seconds * 1000 });
    return true;
  }
  return ++row.n <= limit;
}
