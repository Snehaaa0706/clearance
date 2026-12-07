import { z } from "zod";

/**
 * A guide is a set of facts with sources, and advice that points back at them.
 *
 * Difficulty hangs off a *path* (what the developer's agent needs to do), not off
 * the app. Gmail "send" and Gmail "read" are the same app and a different project.
 */

export const STAGES = ["you", "pilot", "everyone"] as const;
export type StageKey = (typeof STAGES)[number];

export const STAGE_LABEL: Record<StageKey, string> = {
  you: "Your own account",
  pilot: "First customers",
  everyone: "Any customer",
};

const factFields = {
  id: z.string().regex(/^f\d+$/),
  claim: z.string().min(8),
  /** page = read on a page. probe = our server called an endpoint. form = used the provider's real screens while signed in. Library guides only. */
  from: z.enum(["page", "probe", "form"]),
  url: z.url(),
  /** Exact words on the page. Short enough to Ctrl+F, long enough to be unique. */
  anchor: z.string().max(110).optional(),
};

export const DraftFact = z.object(factFields);

export const Fact = z.object({
  ...factFields,
  status: z.enum(["tested", "official", "third_party", "unconfirmed"]),
  checkedOn: z.string(),
  note: z.string().optional(),
});

export const Stage = z.object({
  key: z.enum(STAGES),
  reach: z.enum(["open", "conditional", "closed"]),
  summary: z.string(),
  /** The ceiling you hit at this stage, e.g. "100 users, for the life of the project". */
  limit: z.string().optional(),
  workMinutes: z.tuple([z.number().min(0), z.number().min(0)]),
  waitDays: z.number().min(0).nullable(),
  waitBasis: z.enum(["none", "published", "estimate", "unknown"]),
  waitText: z.string().optional(),
  facts: z.array(z.string()),
});

export const Path = z.object({
  key: z.string().regex(/^[a-z0-9-]+$/),
  goal: z.string(),
  scopes: z.array(z.string()),
  stages: z
    .array(Stage)
    .length(3)
    .refine((all) => all.every((s, i) => s.key === STAGES[i]), "Stages must be you, pilot, everyone, in that order"),
});

export const Step = z.object({
  title: z.string(),
  paths: z.array(z.string()).optional(),
  stage: z.enum(STAGES),
  owner: z.enum(["agent", "you", "provider"]),
  how: z.string(),
  url: z.url().optional(),
  done: z.string(),
  /** Only for owner "you": why an agent should not do this one. */
  why: z.string().optional(),
  facts: z.array(z.string()),
});

const body = {
  name: z.string(),
  website: z.url(),
  portal: z.url().optional(),
  officialDomains: z.array(z.string()),
  headline: z.string(),
  trap: z.string().optional(),
  trapFacts: z.array(z.string()),
  skip: z.object({ text: z.string(), facts: z.array(z.string()) }).optional(),
  /** What to have ready. stage is the first one that needs it. cost only when a source says it is paid for. */
  needs: z
    .array(z.object({ what: z.string(), stage: z.enum(STAGES).optional(), cost: z.string().optional(), paths: z.array(z.string()).optional(), facts: z.array(z.string()) }))
    .max(8)
    .optional(),
  paths: z.array(Path).min(1).max(3),
  steps: z.array(Step).min(2),
  stuck: z.array(z.object({ when: z.string(), then: z.string(), facts: z.array(z.string()) })),
  unknowns: z.array(z.object({ question: z.string(), matters: z.string(), ask: z.string() })),
  kit: z.array(z.object({ label: z.string(), body: z.string() })),
};

/** What the writing model hands us. No status fields: it does not get to grade itself. */
export const Draft = z.object({ ...body, facts: z.array(DraftFact).min(1) });

export const Guide = z.object({
  ...body,
  slug: z.string(),
  composioManaged: z.boolean().nullable(),
  facts: z.array(Fact).min(1),
  origin: z.enum(["library", "agent"]),
  createdOn: z.string(),
  run: z
    .object({
      query: z.string(),
      seconds: z.number(),
      rounds: z.number(),
      pages: z.array(z.object({ url: z.string(), title: z.string().optional() })),
      probes: z.number(),
      model: z.string(),
      adjustments: z.array(z.string()),
      /** What the first draft was sent back with. */
      notes: z.array(z.string()).optional(),
      /** Written by the safety net because every better model was busy. */
      weak: z.boolean().optional(),
    })
    .optional(),
});

export type Draft = z.infer<typeof Draft>;
export type Guide = z.infer<typeof Guide>;
export type Fact = z.infer<typeof Fact>;
export type DraftFact = z.infer<typeof DraftFact>;
export type Stage = z.infer<typeof Stage>;
export type Path = z.infer<typeof Path>;
export type Step = z.infer<typeof Step>;
