import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GuideView } from "@/components/GuideView";
import { DEFAULT_REDIRECT, isStage } from "@/lib/markdown";
import { getGuide } from "@/lib/store";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ path?: string; for?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const g = await getGuide((await params).slug);
  return g ? { title: `${g.name} OAuth app: time, steps and approval`, description: g.headline } : {};
}

const date = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

const count = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

export default async function Page({ params, searchParams }: Props) {
  const g = await getGuide((await params).slug);
  if (!g) notFound();
  const { path, for: until } = await searchParams;
  return (
    <article className="guide">
      <GuideView
        g={g}
        startPath={path}
        startUntil={isStage(until) ? until : "everyone"}
        redirect={DEFAULT_REDIRECT}
        intro={
          <>
            <h1>{g.name}</h1>
            <p className="headline">{g.headline}</p>
            <p className="small">
              {g.origin === "library" ? (
                <>Sources checked {date(g.createdOn)}.</>
              ) : (
                <>Written by an agent on {date(g.createdOn)} and not reviewed by a person. Check the sources before you rely on a date.</>
              )}
            </p>
            {g.run?.weak && (
              <p className="small">
                <b>The better free models were busy or used up for the day, so a smaller one wrote this.</b> Expect rough edges, and <Link prefetch={false} href={`/investigate?q=${encodeURIComponent(g.run.query)}&again=1`}>research it again</Link> later.
              </p>
            )}
            {g.run && g.run.adjustments.length > 0 && (
              <p className="small">
                <b>The source check changed this guide after it was written.</b> Where the summary above and the times below disagree, trust the times. <a href="#made">What changed</a>
              </p>
            )}
          </>
        }
        made={g.run && (
          <section id="made">
            <h2>How this was made</h2>
            <p>
              Someone asked for &ldquo;{g.run.query}&rdquo;. Starting from the provider&rsquo;s own site, the agent opened {count(g.run.pages.length, "page")} in {count(g.run.rounds, "round")} and tested {count(g.run.probes, "address", "addresses")}. It took {g.run.seconds} seconds, using {g.run.model}.
            </p>
            {g.run.adjustments.length > 0 && (
              <>
                <h3>What the checker changed</h3>
                <ul>{g.run.adjustments.map((a) => <li key={a}>{a}</li>)}</ul>
              </>
            )}
            {!!g.run.notes?.length && (
              <details>
                <summary>What the first draft was sent back with</summary>
                <ul>{g.run.notes.map((n) => <li key={n}>{n}</li>)}</ul>
              </details>
            )}
            <details>
              <summary>Pages it opened</summary>
              <ul>{g.run.pages.map((p) => <li key={p.url}><a href={p.url}>{p.title || p.url}</a></li>)}</ul>
            </details>
            <p><Link prefetch={false} href={`/investigate?q=${encodeURIComponent(g.run.query)}&again=1`}>Research it again</Link></p>
          </section>
        )}
      />
    </article>
  );
}
