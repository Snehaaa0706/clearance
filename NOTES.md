# Notes

The longer version of the README, for anyone who wants the reasoning.

## What I learned about the problem

**Some gates need customers before they let you have customers.** Slack wants 10 active workspaces before you can submit, and throttles message reading until you are approved. Xero wants 10 customers for certification, and its free plan stops at 5. Spotify allows 5 users, then asks for 250,000. A list of requirements does not show you that. A timeline does.

**Your own app does not mean only your brand.** Registering a real GitHub app showed this. The consent screen told users the app was "created less than a day ago", had "fewer than 10 GitHub users", and would send them to `backend.composio.dev`. Composio's docs do say the callback domain stays. The GitHub pages we read did not mention the rest. So the guide says to register early, under your organisation, and what you can do about the domain.

**"Bring your own app" is two different problems.** Composio's directory lists 548 OAuth toolkits without a managed app. 325 of them are MCP servers, and 8 of the 10 MCP servers we tested publish a way for clients to register themselves. The other 223 are where a developer is stuck filling in forms.

**The last step is easy to get wrong.** The redirect address in the provider's form has to match the one in the Composio auth config, and some toolkits default to an older address. Creating an auth config also does not make sessions use it: you have to pass its ID. Each guide now has a step for both, ending with one test connection.

## How a live run works

1. **Research.** A small Gemini model names the product and where its docs probably are. Code opens those pages, tests the provider's sign-in servers (read-only) and ranks the links it finds. The model picks which to follow, up to 20 pages. There is no search service to pay for, and most sources end up being the provider's own.
2. **Write.** A better Gemini model gets the page text and the test results, and returns a structured guide. It only sees pages opened in this run, which keeps old knowledge out.
3. **Check.** `lib/verify.ts` confirms or rejects every fact, pulls back claims that lost their support and records each change. No model involved. This first version is saved at once, so there is something to read.
4. **Send it back.** `lib/review.ts` writes notes on the draft: facts that failed, a headline with no time in it, a page about review that nothing cites. The model fixes it and the check runs again. If the new version has weaker support, the first one stays.
5. **Save.** The guide gets a permanent link, a Markdown version at `/g/<app>/guide.md` and JSON at `/api/guides/<app>`. The job runs on the server, so closing the tab does not stop it.

## What live runs changed

- **Calendly:** the guide said no approval is required. The docs never mention approval. A developer would have planned a launch on that. Silence now becomes "no review mentioned", with a way to test it.
- **Calendly again:** told to fix a weak quote, the model cited a heading that was on the page and proved nothing. A quote now has to share words or numbers with its claim.
- **Pipedrive:** with the better models busy, a small one wrote a guide that looked complete and missed the best route, a private app that needs no review. It now starts over with a better model, or the guide says a small one wrote it.

The rest are on [/evidence](https://clearance-two-sand.vercel.app/evidence).

## Why the command line is one file

The first plan was `npx` with a package served from this site. npm 12 refuses packages from a web address unless you turn a safety setting off, and a tool like this should not ask you to. One file runs wherever Node does, and you can read it before you run it. It never starts live research from a typo: it asks first, or needs `--live`.

## Smaller limits

- If a page is empty without JavaScript, the agent asks a public reader (r.jina.ai) to render it, which does not always work.
- On the free Gemini tier, Google may use what is sent to improve its products. We send the app's name and public web pages, and nothing about the visitor.
- The tests run the agent code against a stand-in model server. They check the plumbing, not the model's judgement.
