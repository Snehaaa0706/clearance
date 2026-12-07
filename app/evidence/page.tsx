import type { Metadata } from "next";
import Link from "next/link";
import checks from "@/data/checks.json";
import { library } from "@/lib/library";

export const metadata: Metadata = { title: "How we check" };

export default function Page() {
  const facts = library.flatMap((g) => g.facts);
  const pages = facts.filter((f) => f.from === "page");
  return (
    <article className="guide">
      <div className="lead short">
        <h1>How we check</h1>
        <p className="headline">A model finds the facts. Code decides which ones count.</p>
      </div>
      <div className="body">
        <section>
          <h2>The labels</h2>
          <dl className="stuck">
            <div><dt>Tested</dt><dd>We called the provider&rsquo;s server, or used its real screens, and saw it ourselves.</dd></div>
            <div><dt>Provider source</dt><dd>The exact words are on a page on the provider&rsquo;s own site. A program looked for them. The link takes you to the line.</dd></div>
            <div><dt>Third-party source</dt><dd>The words are there, but on someone else&rsquo;s site. Useful for waiting times, and weaker.</dd></div>
            <div><dt>Not confirmed</dt><dd>The program could not find the words. We keep the claim visible and say so, because hiding it would look like we had never checked.</dd></div>
          </dl>
        </section>

        <section>
          <h2>What code overrules</h2>
          <ul>
            <li>A wait marked as published turns into an estimate if no confirmed source gives a time.</li>
            <li>&ldquo;No wait&rdquo; turns into unknown if no provider page backs it, and into &ldquo;no review mentioned&rdquo; if the pages are silent about who can connect.</li>
            <li>A quote that is on the page but has nothing to do with the claim does not count.</li>
            <li>Steps that need your login are never given to an agent.</li>
            <li>&ldquo;Closed to most teams&rdquo; needs the provider to say it.</li>
            <li>The overall rating is worked out from the stages. The model never picks it.</li>
          </ul>
        </section>

        <section>
          <h2>What we had wrong</h2>
          <p>These are things we expected while researching the library, and what the sources said. Most of them changed how the live agent works.</p>
          <div className="scroll">
            <table>
              <thead><tr><th>App</th><th>What we expected</th><th>What is true</th><th>What changed</th></tr></thead>
              <tbody>
                {checks.corrected.map((c) => (
                  <tr key={c.assumed}><td><Link href={`/g/${c.guide}`}>{c.app}</Link></td><td>{c.assumed}</td><td>{c.found}</td><td>{c.so}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h2>What live runs got wrong</h2>
          <p>The first live runs on real apps were not good enough. This is what went wrong, and what we changed.</p>
          <div className="scroll">
            <table>
              <thead><tr><th>App</th><th>What happened</th><th>What changed</th></tr></thead>
              <tbody>
                {checks.live.map((c) => (
                  <tr key={c.happened}><td>{c.app}</td><td>{c.happened}</td><td>{c.so}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h2>What we tested</h2>
          <p>
            On 7 and 8 December 2026 we opened every page the library cites and searched for each line. All {pages.length} were there, across {new Set(pages.map((f) => f.url)).size} pages. That shows the words exist. It does not show that we read them correctly, so follow the link if a lot depends on it.
          </p>
          <dl className="stuck">
            {checks.tested.map((t) => (
              <div key={t.what}><dt>{t.what}</dt><dd>{t.how} <b>{t.result}</b></dd></div>
            ))}
          </dl>
        </section>

        <section>
          <h2>What we did not test</h2>
          <ul>{checks.notTested.map((t) => <li key={t}>{t}</li>)}</ul>
        </section>
      </div>
    </article>
  );
}
