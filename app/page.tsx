import Link from "next/link";
import { Ask } from "@/components/Ask";
import { Both } from "@/components/Both";
import { Sample } from "@/components/Sample";
import { Terminal } from "@/components/Terminal";
import { Axis, Track, TrackKey } from "@/components/Track";
import { directory, queue } from "@/lib/catalog";
import { library } from "@/lib/library";
import { recentGuides } from "@/lib/store";

export const dynamic = "force-dynamic";

const trap: Record<string, string> = {
  linear: "Needs no app at all over MCP",
  github: "Customers' org owners have to approve it",
  linkedin: "A rejected app can never reapply",
  docusign: "Customers' accounts need a partnership",
  gmail: "Reading mail adds a yearly assessment",
  slack: "10 workspaces before you can submit",
  xero: "Needs 10 customers, free plan stops at 5",
  spotify: "250,000 monthly users to go past 5",
};

export default async function Home() {
  const recent = await recentGuides();
  const own = queue.filter((a) => !a.managed);
  const managed = queue.filter((a) => a.managed);
  const gmail = library.find((g) => g.slug === "gmail")!;
  return (
    <>
      <div className="lead hero">
        <div>
          <h1>How long until your OAuth app is ready for real users?</h1>
          <p>Registering the app takes minutes. Getting it cleared for other people&rsquo;s accounts can take minutes, months, or never happen. Look up the provider before you promise a date.</p>
          <Ask names={[...library, ...recent].map((g) => ({ name: g.name, slug: g.slug }))} />
          <p className="small">Not in the library? An agent reads the provider&rsquo;s docs, tests its OAuth servers and writes the guide while you watch.</p>
        </div>
        <Sample name={gmail.name} slug={gmail.slug} paths={gmail.paths} />
      </div>

      <div className="body">
        <section id="library">
          <h2>Checked guides</h2>
          <p>How long until your first few customers can connect, and then any customer, in the longest published case. Slack and Xero also want a number of customers first, and the time to find them is not drawn.</p>
          <TrackKey />
          <div className="board" role="table" aria-label="Time to launch by app">
            <div className="row head" role="row">
              <span role="columnheader">What your agent does</span>
              <div role="columnheader" aria-label="Timeline"><Axis /></div>
              <span role="columnheader" className="both"><span>First customers</span><span>Any customer</span></span>
            </div>
            {library.map((g) => (
              <div className="app" role="rowgroup" key={g.slug}>
                <h3>{g.name} <small>{trap[g.slug]}</small></h3>
                {g.paths.map((p) => (
                  <Link className="row" role="row" key={p.key} href={`/g/${g.slug}?path=${p.key}`}>
                    <span role="cell"><span className="hide">{g.name}: </span>{p.goal}</span>
                    <div role="cell"><Track path={p} /></div>
                    <span role="cell"><Both path={p} /></span>
                  </Link>
                ))}
              </div>
            ))}
          </div>
        </section>

        <Terminal g={gmail} />

        {recent.length > 0 && (
          <section>
            <h2>Written live</h2>
            <p>Written by the agent for someone who asked. The sources were checked in code, and nobody has edited them.</p>
            <ul className="recent">
              {recent.map((g) => (
                <li key={g.slug}><Link href={`/g/${g.slug}`}><b>{g.name}</b><span>{g.headline}</span></Link></li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h2>Three things with similar names</h2>
          <dl className="chain">
            <div>
              <dt>Provider OAuth app</dt>
              <dd>One per provider. You register it with Slack or Google and get a client ID and secret. It carries your name, your limits and your approval status. These guides are about this one.</dd>
            </div>
            <div>
              <dt>Auth config</dt>
              <dd>One per setup. It is where Composio keeps that client ID and secret, plus the scopes to ask for. You can use Composio&rsquo;s app or your own.</dd>
            </div>
            <div>
              <dt>Connection</dt>
              <dd>One per user and account. It is created when someone clicks Allow. If your OAuth app is capped or unapproved, this is where it fails, in front of your customer.</dd>
            </div>
          </dl>
        </section>

        <section>
          <h2>The other {queue.length}</h2>
          <p>
            The library is planned at 100 apps. Composio&rsquo;s directory lists {directory.counts.bringYourOwn} OAuth toolkits where you bring your own app. {directory.counts.bringYourOwnMcp} of those are MCP servers, where the client can often register itself. The other {directory.counts.bringYourOwn - directory.counts.bringYourOwnMcp} are where people get stuck, so most of this list comes from there. Pick one and the agent will write it now.
          </p>
          <h3>You have to register your own</h3>
          <ul className="names">
            {own.map((a) => (
              <li key={a.name}><Link prefetch={false} href={`/investigate?q=${encodeURIComponent(a.site)}`}>{a.name}</Link></li>
            ))}
          </ul>
          <h3>Composio has an app, and you may want your own</h3>
          <ul className="names">
            {managed.map((a) => (
              <li key={a.name}><Link prefetch={false} href={`/investigate?q=${encodeURIComponent(a.name)}`}>{a.name}</Link></li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
