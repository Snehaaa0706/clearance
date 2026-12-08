import type { Step } from "./schema";

/** What a step asks you to paste. Only while setting up, which is when forms ask for it. */
export function asksFor(s: Step): ("redirect" | "scopes")[] {
  if (s.owner !== "you" || s.stage !== "you") return [];
  const text = `${s.title} ${s.how}`;
  return [...(/redirect|callback/i.test(text) ? ["redirect" as const] : []), ...(/\bscopes?\b|\bpermissions?\b/i.test(text) ? ["scopes" as const] : [])];
}
