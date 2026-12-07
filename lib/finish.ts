import { library } from "./library";
import type { Guide, Step } from "./schema";

/**
 * Steps that are the same for every provider.
 *
 * A client ID on its own does nothing for a user. Every guide ends this stage the same way:
 * put the app into Composio and connect one account. It is the same for every provider, so it
 * lives here and not in each guide. The steps are from the two docs pages linked below.
 */
const DOCS = "https://docs.composio.dev/docs/authentication/white-labeling-authentication";

/** Over MCP the client can register itself, so there is nothing to paste. */
const registers = (g: Guide) => g.paths.filter((p) => !/\bMCP\b/.test(p.goal));

export function withFinish(g: Guide): Guide {
  const paths = registers(g);
  if (!paths.length) return g;
  const ours = library.some((l) => l.slug === g.slug);
  const only = paths.length === g.paths.length ? undefined : paths.map((p) => p.key);

  const step: Step = {
    title: "Add it to Composio and connect one account",
    stage: "you",
    owner: "you",
    paths: only,
    how: `${ours || g.composioManaged ? "" : `Check that Composio has a ${g.name} toolkit. If not, keep the secret on your own server and run the sign-in there. `}In Composio, create an auth config for ${g.name}, choose OAuth2 and turn on "Use your own developer credentials". Paste the client ID and secret and pick the same scopes. Set the redirect URI to the exact address you registered, because the form can start with an older one. Then connect your own account. Composio runs the sign-in and refreshes tokens from here. In your code, pass the new auth config's ID when you create a session. Making one does not switch you over.`,
    url: DOCS,
    done: "The account shows as Active, and one tool call returns real data.",
    why: "It handles your client secret.",
    facts: [],
  };
  const has = g.steps.some((s) => /auth config/i.test(s.how));
  const at = g.steps.findLastIndex((s) => s.stage === "you") + 1;
  const steps = has ? [...g.steps] : [...g.steps.slice(0, at), step, ...g.steps.slice(at)];
  // Small models hand everything to you. This one is an agent's job with any provider.
  if (!steps.some((s) => s.owner === "agent")) steps.unshift(scopes(g, only));
  return { ...g, steps, kit: ours ? [...g.kit, { label: "Composio auth config (Python)", body: snippet(g) }] : g.kit };
}

const scopes = (g: Guide, paths?: string[]): Step => ({
  title: "List the permissions you need",
  stage: "you",
  owner: "agent",
  paths,
  how: `Have your agent go through your code, list every ${g.name} call your product makes and find the smallest permission that covers each one. Ask for those and nothing else.`,
  done: "Each permission has a feature next to it.",
  facts: [],
});

function snippet(g: Guide) {
  const env = g.slug.toUpperCase().replace(/-/g, "_");
  return `# From docs.composio.dev/docs/authentication/programmatic-auth-configs
import os
from composio import Composio

composio = Composio()
auth_config = composio.auth_configs.create(
    toolkit="${g.slug}",
    options={
        "type": "use_custom_auth",
        "auth_scheme": "OAUTH2",
        "name": "{{app}} ${g.name}",
        "credentials": {
            "client_id": os.environ["${env}_CLIENT_ID"],
            "client_secret": os.environ["${env}_CLIENT_SECRET"],
            # Must be the exact address you registered with ${g.name}
            "oauth_redirect_uri": "{{redirect}}",
        },
    },
)

# Sessions keep using the old app until you pass the new ID
session = composio.sessions.create(
    user_id="user_123",
    auth_configs={"${g.slug}": auth_config.id},
)`;
}
