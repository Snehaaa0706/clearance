import type { Guide, StageKey } from "./schema";
import { STAGE_LABEL, STAGES } from "./schema";
import { formatWait, formatWork, sayReach } from "./time";
import { deepLink } from "./verify";

const STATUS = { tested: "tested", official: "provider source", third_party: "third-party source", unconfirmed: "NOT CONFIRMED" };

export const DEFAULT_REDIRECT = "https://backend.composio.dev/api/v3/toolkits/auth/callback";

export const isStage = (v: unknown): v is StageKey => STAGES.includes(v as StageKey);

/** The same guide for a ticket, a repo or another agent. With a choice, only what that choice needs. */
export function toMarkdown(g: Guide, self?: string, only: { path?: string; until?: StageKey } = {}) {
  const paths = g.paths.some((p) => p.key === only.path) ? g.paths.filter((p) => p.key === only.path) : g.paths;
  const keys = paths.map((p) => p.key);
  const far = STAGES.indexOf(only.until ?? "everyone");
  const n = new Map(g.facts.map((f, i) => [f.id, i + 1]));
  const refs = (ids: string[]) => (ids.length ? " " + ids.map((id) => `[${n.get(id)}]`).join("") : "");
  const out: string[] = [];
  const p = (...l: string[]) => out.push(...l);

  p(`# ${g.name}: getting your OAuth app ready for customers`, "", g.headline, "");
  p(`Checked ${g.createdOn}. ${g.origin === "agent" ? "Written by an agent from live sources. Nobody has reviewed it." : "Library guide."}${self ? ` ${self}` : ""}`, "");
  p("For agents: do the steps marked AGENT. Stop and ask at every step marked YOU. Never accept terms, pay, submit a form or handle a client secret on someone's behalf.", "");
  if (g.trap) p(`**Watch out.** ${g.trap}${refs(g.trapFacts)}`, "");
  if (g.skip) p(`**You may not need an app.** ${g.skip.text}${refs(g.skip.facts)}`, "");

  if (g.portal) p(`Developer page: ${g.portal}`, "");
  const needs = (g.needs ?? []).filter((n) => (!n.paths || n.paths.some((k) => keys.includes(k))) && STAGES.indexOf(n.stage ?? "you") <= far);
  if (needs.length) {
    p("## Before you start", "");
    for (const n of needs) {
      const goals = g.paths.filter((x) => n.paths?.includes(x.key)).map((x) => x.goal);
      p(`- ${n.what}.${n.stage && n.stage !== "you" ? ` Needed for: ${STAGE_LABEL[n.stage].toLowerCase()}.` : ""}${n.cost ? ` **Cost: ${n.cost}.**` : ""}${goals.length && paths.length > 1 && goals.length < paths.length ? ` Only for: ${goals.join("; ")}.` : ""}${refs(n.facts)}`);
    }
    p("");
  }

  for (const path of paths) {
    p(`## Path: ${path.goal}`, "", `First customers: ${sayReach(path, "pilot")}. Any customer: ${sayReach(path)}.${path.scopes.length ? ` Scopes: ${path.scopes.map((x) => `\`${x}\``).join(", ")}.` : ""}`, "");
    p("| Stage | Work (our estimate) | Wait | Limit |", "|---|---|---|---|");
    for (const s of path.stages) p(`| ${STAGE_LABEL[s.key]} | ${formatWork(s.workMinutes)} | ${formatWait(s)} | ${s.limit ?? "none found"}${refs(s.facts)} |`);
    p("");
    if (far < 2) p(`Only the steps until this stage: ${STAGE_LABEL[STAGES[far]].toLowerCase()}.`, "");
    let i = 0;
    for (const s of g.steps) {
      if ((s.paths && !s.paths.includes(path.key)) || STAGES.indexOf(s.stage) > far) continue;
      const who = s.owner === "agent" ? "AGENT" : s.owner === "you" ? "YOU" : g.name.toUpperCase();
      p(`${++i}. **[${who}] ${s.title}.** ${s.how}${refs(s.facts)}${s.url ? ` ${s.url}` : ""}`);
      if (s.why) p(`   Why not an agent: ${s.why}`);
      p(`   Done when: ${s.done}`);
    }
    p("");
  }
  if (g.stuck.length) {
    p("## If you get stuck", "");
    for (const s of g.stuck) p(`- **${s.when}.** ${s.then}${refs(s.facts)}`);
    p("");
  }
  if (g.unknowns.length) {
    p("## What we could not confirm", "");
    for (const u of g.unknowns) p(`- **${u.question}** ${u.matters} ${u.ask}`);
    p("");
  }
  if (g.kit.length) {
    p("## Text to paste", "", `Replace the {{placeholders}}. The Composio redirect URI is ${DEFAULT_REDIRECT}`, "");
    for (const k of g.kit) p(`### ${k.label}`, "", "```", k.body, "```", "");
  }
  p("## Evidence", "");
  g.facts.forEach((f, i) => p(`${i + 1}. (${STATUS[f.status]}) ${f.claim} ${deepLink(f)}${f.note ? ` Note: ${f.note}` : ""}`));
  return out.join("\n") + "\n";
}
