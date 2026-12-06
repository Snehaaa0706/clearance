import type { Draft } from "../lib/schema";
import type { Page, ProbeResult } from "../lib/verify";

export const PAGES: Page[] = [
  { url: "https://docs.acme.test/oauth", title: "Create an app", text: "Open Settings and click **Create app**. You get a client ID immediately. New apps can be used by your own account." },
  { url: "https://docs.acme.test/review", title: "App review", text: "Apps must pass review before other accounts can connect. Review takes up to 5 business days." },
  { url: "https://medium.com/acme-review", title: "Our Acme review", text: "In the end it took us three weeks." },
];

export const PROBES: ProbeResult[] = [
  { url: "https://mcp.acme.test/.well-known/oauth-authorization-server", ok: true, status: 200, issuer: "https://mcp.acme.test", registrationEndpoint: "https://mcp.acme.test/register" },
];

/** What a model might hand back: mostly right, with the kinds of mistake we want caught. */
export const draft = (): Draft => ({
  name: "Acme",
  website: "https://www.acme.test",
  portal: "https://acme.test/settings",
  officialDomains: ["docs.acme.test", "medium.com"],
  headline: "About a week.",
  trapFacts: [],
  skip: { text: "Connect over MCP.", facts: ["f4"] },
  paths: [
    {
      key: "main",
      goal: "Read records",
      scopes: ["read"],
      stages: [
        { key: "you", reach: "open", summary: "Create it.", workMinutes: [10, 20], waitDays: 0, waitBasis: "none", facts: ["f1"] },
        { key: "pilot", reach: "open", summary: "No limits before review.", workMinutes: [10, 20], waitDays: 0, waitBasis: "none", facts: ["f3"] },
        { key: "everyone", reach: "conditional", summary: "Review.", workMinutes: [60, 120], waitDays: 7, waitBasis: "published", facts: ["f2"] },
      ],
    },
  ],
  steps: [
    { title: "Create the app", stage: "you", owner: "you", how: "Open settings.", url: "https://acme.test/settings", done: "You have a client ID.", why: "It creates a secret.", facts: ["f1"] },
    { title: "Submit", stage: "everyone", owner: "you", how: "Send the form.", url: "https://evil.test/phish", done: "Submitted.", why: "You sign for it.", facts: ["f2"] },
  ],
  stuck: [],
  unknowns: [],
  kit: [{ label: "Form values", body: "Name: {{app}}" }],
  facts: [
    { id: "f1", claim: "You create the app yourself and get a client ID at once.", from: "page", url: "https://docs.acme.test/oauth", anchor: "You get a client ID immediately" },
    { id: "f2", claim: "Review takes up to five business days.", from: "page", url: "https://docs.acme.test/review", anchor: "up to 5 business days" },
    { id: "f3", claim: "Unreviewed apps can have 50 users.", from: "page", url: "https://docs.acme.test/review", anchor: "up to 50 users before review" },
    { id: "f4", claim: "The MCP server lists a registration endpoint.", from: "probe", url: "https://mcp.acme.test/.well-known/oauth-authorization-server" },
  ],
});
