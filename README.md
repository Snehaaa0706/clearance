# Clearance

How long until your OAuth app is ready for real users, and what to do next.

**Live:** https://clearance-two-sand.vercel.app

Look up a provider and get the time to each stage, the steps split between you and your agent, what to do when you are blocked, and a source for each fact. If the app is not in the library, an agent researches it while you watch and gives you a link to share.

**Try first**

- `/g/gmail`, and change the job or who has to connect. The time, the checklist and the steps follow
- `/g/xero`, where one rule stops you from meeting another
- `/g/linear`, where you may not need an app at all
- `/evidence`, for what we got wrong and what we did not test
- Then type an app that is not listed. It usually takes one to four minutes

**Or stay in your terminal.** One file, nothing to install:

```bash
curl -fsSLO https://clearance-two-sand.vercel.app/clearance.mjs
node clearance.mjs gmail --for first      # the time and the steps for your first customers
node clearance.mjs gmail 4                # one step in full, with the values to paste
node clearance.mjs gmail --md > gmail.md  # for a repo or a coding agent
node clearance.mjs notion --live          # no guide yet? An agent writes it while you wait
```

`list`, `--job`, `--paste` and `--json` are there too. `--help` explains them. The file is [public/clearance.mjs](public/clearance.mjs), and `CLEARANCE_URL=http://localhost:3000` points it at your own copy.

## Run it

Node 20 or newer. The library works without a key.

```bash
npm install
cp .env.example .env.local    # add GEMINI_API_KEY for live research, free at aistudio.google.com/apikey
npm run dev                   # http://localhost:3000

npm test                                # no key needed
npm run check:library                   # re-open every cited page and look for each line
npm run investigate -- pipedrive.com    # one live run in the terminal (export the key first)
```

To deploy, import the repo into Vercel, add `GEMINI_API_KEY`, and connect a free Upstash Redis database from the Storage tab. Live research stays off without the database, because there would be nowhere to keep the link you share.

## Key decisions

- **Time three stages, not one.** Creating the app is rarely the hard part. The gap is between your own account, your first customers and any customer.
- **Ask what the agent does before giving an answer.** Sending from Gmail is up to 10 days of review. Reading Gmail is several weeks plus a yearly security assessment. One rating for "Gmail" would be wrong for somebody.
- **Eight guides, each with a different kind of gate.** More apps of the same kind would have taught me less.
- **The model cannot grade its own facts.** It gives a claim, a URL and the exact words. Code looks for those words in the page it fetched, and the reader sees "Not confirmed" if they are missing.
- **"Unknown" is a normal answer.** LinkedIn, Xero and DocuSign do not publish some of their waits. An invented number would end up in someone's launch plan. "No review needed" also has to come from a provider page.
- **Anything done in your name is your step.** The live agent reads docs and tests public sign-in servers. It does not create apps, accept terms, submit forms or handle secrets.
- **It runs on free models,** so anyone can try it without a card. Several are asked and the first to start writing gets the job. If only a small one was free, the guide says so.

[NOTES.md](NOTES.md) has what I learned about the problem, how a live run works, and which mistakes changed the code.

## How I used agents

I used AI agents for research and in writing the code. For the library, an agent read the provider docs in a real browser, tested sign-in servers, opened LinkedIn's create-app form and stopped at the terms, and registered a test app on GitHub. All 71 quoted lines, on 38 pages, were then found on the live pages.

What the agent expected was wrong several times: 25 test users on Spotify (now 5), 25 free connections on Xero (now 5), and a DocuSign rule that was dropped in 2025. That is why the live agent may not use a number it has not read in the same run.

## Limitations

- One real app was registered, on GitHub. Nothing was submitted for review, so waiting times are what providers publish, and work times are estimates.
- Finding the words on a page does not prove they were understood. Facts are checked. The advice around them is not. Links open at the exact line so you can judge.
- Live guides are not reviewed by a person, and say so at the top.
- The live agent cannot sign in, and some pages that need JavaScript stay empty.
- Free models get overloaded. A run stops at four and a half minutes, and at a bad moment it can fail or come from the small model. The free tier also has a daily limit.
- Library guides go out of date. `check:library` finds lines that disappeared, not new rules on pages we never cited.

## Next

1. Take one app through each kind of gate and replace the estimates with measured times.
2. Let developers report how long their review took. Providers rarely publish it, and Composio's users would know.
3. Show the guide inside Composio when someone chooses to use their own credentials.
