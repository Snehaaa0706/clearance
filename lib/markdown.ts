import type { Guide } from "./schema";
import { STAGE_LABEL } from "./schema";
import { BAND_LABEL, band, formatWait, formatWork } from "./time";
import { deepLink } from "./verify";

const STATUS = { tested: "tested", official: "provider source", third_party: "third-party source", unconfirmed: "NOT CONFIRMED" };

export const DEFAULT_REDIRECT = "https://backend.composio.dev/api/v3/toolkits/auth/callback";

/** The same guide for a ticket, a repo or another agent. */
export function toMarkdown(g: Guide, self?: string) {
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
  if (g.needs?.length) {
    p("## Before you start", "");
    for (const n of g.needs) {
      const goals = g.paths.filter((x) => n.paths?.includes(x.key)).map((x) => x.goal);
      p(`- ${n.what}.${n.cost ? ` **Cost: ${n.cost}.**` : ""}${goals.length && goals.length < g.paths.length ? ` Only for: ${goals.join("; ")}.` : ""}${refs(n.facts)}`);
    }
    p("");
  }

  for (const path of g.paths) {
    p(`## Path: ${path.goal}`, "", `First customers: ${BAND_LABEL[band(path, "pilot")]}. Any customer: ${BAND_LABEL[band(path)]}. Scopes: ${path.scopes.join(", ")}.`, "");
    p("| Stage | Work (our estimate) | Wait | Limit |", "|---|---|---|---|");
    for (const s of path.stages) p(`| ${STAGE_LABEL[s.key]} | ${formatWork(s.workMinutes)} | ${formatWait(s)} | ${s.limit ?? "none found"}${refs(s.facts)} |`);
    p("");
    let i = 0;
    for (const s of g.steps) {
      if (s.paths && !s.paths.includes(path.key)) continue;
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
