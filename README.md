# Clearance

How long until your OAuth app is ready for real users, and what to do next.

**Live:** https://clearance-two-sand.vercel.app

Look up a provider and get a guide: time to each stage, steps split between you and your agent, what to do when you are blocked, and a source for each fact. If the app is not in the library, an agent researches it while you watch and gives you a link to share.

Try these first:

- `/g/gmail` and switch between "send" and "read"
- `/g/xero` for a rule that blocks you from meeting another rule
- `/g/linear` for a case where you may not need an app at all
- `/evidence` for what we got wrong and what we did not test
- Then type an app that is not listed. It usually takes one to four minutes, depending on how busy the free models are

## What I learned about the problem

**Creating the app is rarely the hard part.** On all eight providers you create the app yourself, and I estimate under an hour for most of them. What varies is the gap between "works on my account" and "works for a customer". So each guide times three stages: your own account, your first customers, any customer.

**Difficulty belongs to the job, not the app.** Sending from Gmail is up to 10 days of review. Reading Gmail is several weeks, plus a security assessment every year. One rating for "Gmail" would be wrong for somebody, so the first thing a guide asks is what your agent does.

**Some gates need customers before they let you have customers.** Slack wants 10 active workspaces before you can submit, and throttles message reading until you are approved. Xero wants 10 customers for certification, and its free plan stops at 5. Spotify allows 5 users, then asks for 250,000. A list of requirements does not show you that. A timeline does.

**Your own app does not mean only your brand.** I registered a real GitHub app to check the guide. The consent screen told users it was "created less than a day ago", had "fewer than 10 GitHub users", and would send them to `backend.composio.dev`. So the guide says to register early, under your organisation, and what you can do about the domain. Composio's docs do say its callback domain stays. The GitHub pages I had read did not mention the rest, and I had not pictured how it all looks to a customer.

**"Bring your own app" is two different problems.** Composio's directory lists 548 OAuth toolkits without a managed app. 325 of them are MCP servers, and 8 of the 10 MCP servers I tested publish a way for clients to register themselves. The other 223 are where a developer is stuck filling in forms. That is how I picked the list of 100: 73 of them have no managed app.

## Decisions

| Decision | Why |
|---|---|
| 8 guides, each a different kind of gate | No review, self-registration, identity checks, scope tiers, marketplace, paid tiers, partner programme, closed. More apps of the same kind would have taught me less. |
| The model cannot grade its own facts | It gives a claim, a URL and the exact words. Code looks for those words in the page text we fetched. If they are not there, the reader sees "Not confirmed". |
| "Unknown" is a normal answer | LinkedIn, Xero and DocuSign do not publish some of their waits. The guide says so and tells you who to ask. An invented number would end up in someone's launch plan. |
| "No review needed" must have a source | Silence in the docs is not a yes. Without a provider page, code changes it to unknown, or to "no review mentioned" with a way to test it. |
| The live agent reads and tests, and never registers | It calls public OAuth metadata endpoints. It does not create clients, accept terms or submit forms, because those are done in your name. The same line splits "Agent" steps from "You" steps. |
| Research and writing are separate steps | The writer only sees pages that were opened in this run. That keeps old knowledge out, and lets me cut off slow research and still return something useful. |
| The live agent starts at the provider's own site and follows its links | No search service to pay for, and most sources end up being the provider's. The cost is that it rarely finds other people's stories about how long a review really took. |
| It runs on free models | Anyone reviewing this can run it without a card. Free models are often busy, so it asks several a few seconds apart and the first to start writing gets the job. A small model is the last resort, and the guide says so if it wrote it. Changing provider means changing environment variables. |
| The first checked version is saved at once | A second draft is better, but it can wait on a busy model. You get a link to read while it is being written. |

## How a live run works

1. **Research.** A small Gemini model names the product and where its docs probably are. Our code opens those pages, tests the provider's sign-in servers (read-only), and ranks the links it finds. The model picks which to follow, up to 20 pages.
2. **Write.** A better Gemini model gets the page text and the test results, and returns a structured guide.
3. **Check.** `lib/verify.ts` confirms or rejects every fact, pulls back claims that lost their support and records each change. No model involved.
4. **Send it back.** `lib/review.ts` writes notes on the draft: facts that failed, a headline with no time in it, a page about review that nothing cites. The model fixes it and the check runs again. If the new version has weaker support, the first one stays.
5. **Save.** The guide gets a permanent link, a Markdown version at `/g/<app>/guide.md` and JSON at `/api/guides/<app>`. The job runs on the server, so closing the tab does not stop it.

## What live runs taught me

The first real runs were not good enough, and each one changed the code.

- **Calendly:** the guide said no approval is required. The docs never mention approval. A developer would have planned a launch on that.
- **Calendly again:** told to fix a weak quote, the model cited a heading that was on the page and proved nothing. Checking that words exist is not enough, so a quote now has to share words or numbers with its claim.
- **Pipedrive:** with the better models busy, a small one wrote a guide that looked complete and missed the best route, a private app that needs no review. A finished-looking guide from a weak model is worse than a slow one, so it now starts over or says what it is.

The rest are on `/evidence`.

## How I used agents on the library

I used AI agents for research and in writing the code. For the library, an agent read the provider docs in a real browser, probed the sign-in servers, opened LinkedIn's create-app form and stopped at the terms, and registered a test app on GitHub, which took 15 seconds. Then every cited page was opened again and searched in code for the exact line: 65 of 65 were there. The live agent on the site runs on Gemini, because its free tier lets anyone try it.

What the agent expected was wrong several times. It expected 25 test users on Spotify (now 5), 25 free connections on Xero (now 5) and DocuSign's 20-call rule (dropped in 2025, though DocuSign's own blog still describes it). Those mistakes are why the live agent may not use a number it has not read in the same run. The full list is on `/evidence`.

## Run it

Node 20 or newer.

```bash
npm install
cp .env.example .env.local     # add GEMINI_API_KEY for live research. Free at aistudio.google.com/apikey
npm run dev                    # http://localhost:3000
```

The library works without a key.

```bash
npm test                                 # no key needed
npm run check:library                    # re-open every cited page and look for each line
npm run investigate -- pipedrive.com     # one live run in the terminal (export the key first)
npm run investigate -- --queue 5         # the next five apps on the list of 100
```

**Deploy on Vercel:** import the repo, add `GEMINI_API_KEY`, and connect an Upstash Redis database from the Storage tab. Without the database, live research stays off, because there would be nowhere to keep the link you share. The free plan's 300-second limit is enough.

## Limitations

- One real app was registered, on GitHub. Nothing was submitted for review, so waiting times are what providers publish and not what I measured.
- Apart from GitHub's form, work times are estimates.
- Finding the words on a page proves they are there. It does not prove they were understood. Facts are checked. The advice written around them is not. Links open at the exact line so you can judge.
- Live guides are not reviewed by a person and say so at the top.
- The live agent cannot sign in. If a page is empty without JavaScript, it asks a public reader (r.jina.ai) to render it, which does not always work.
- Free models get overloaded. A live run stops at four and a half minutes, and at a bad moment it can fail or come from the small model. With a paid key this mostly goes away.
- The free Gemini tier has daily limits, and Google may use what is sent to improve its products. We send the app's name and public web pages, and nothing about the visitor.
- The tests run the agent code against a stand-in model server. They check the plumbing, not the model's judgement.
- Library guides go out of date. `check:library` finds lines that have disappeared. It does not notice a new rule on a page we never cited.

## What I would do next

1. Get one real approval through each kind of gate and replace the estimates with measured times.
2. Let developers report how long their review took. Providers do not publish this, and Composio's users would know.
3. Run `check:library` weekly and flag a guide when a cited line disappears.
4. Show the guide inside Composio at the moment someone chooses "use your own credentials".
