import { withFinish } from "@/lib/finish";
import type { Guide } from "@/lib/schema";
import { STAGE_LABEL, STAGES } from "@/lib/schema";
import { SITE } from "@/lib/site";
import { reach, sayReach } from "@/lib/time";
import { Value } from "./Copy";

const COMMANDS = [
  ["gmail --for first", "The time and the steps for your first customers"],
  ["gmail 4", "One step in full, with the values to paste"],
  ["gmail --md > gmail.md", "The guide as a file, for a repo or a coding agent"],
  ["notion --live", "No guide yet? An agent writes it while you wait"],
];

/** What the command line gives you. The output is made from the guide, so it cannot drift. */
export function Terminal({ g }: { g: Guide }) {
  const path = g.paths[0];
  const steps = withFinish(g).steps.filter((s) => (!s.paths || s.paths.includes(path.key)) && s.stage !== "everyone");
  const time = sayReach(path, "pilot");
  return (
    <section id="cli">
      <h2>In your terminal</h2>
      <p>The same guides without leaving your editor. It is one file with nothing to install, and needs Node 20 or newer.</p>
      <div className="cli">
        <div>
          <Value label="Get it once" text={`curl -fsSLO ${SITE}/clearance.mjs`} />
          <dl>
            {COMMANDS.map(([c, what]) => (
              <div key={c}>
                <dt><code>node clearance.mjs {c}</code></dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
          <p className="small">In PowerShell, write curl.exe instead of curl.</p>
        </div>
        <pre tabIndex={0} aria-label="Example output">
          <b>$ node clearance.mjs {g.slug} --for first</b>{"\n\n"}
          {STAGES.map((k, i) => <span key={k}><i>{"○◐●"[i]}</i>{` ${STAGE_LABEL[k].padEnd(18)}${reach(path, k).short}\n`}</span>)}
          {"\n"}<mark>{time[0].toUpperCase() + time.slice(1)}</mark> until your first customers can connect{"\n\n"}
          {steps.map((s, i) => `${i + 1}  ${(s.owner === "agent" ? "AGENT" : "YOU").padEnd(7)}${s.title}\n`)}
        </pre>
      </div>
    </section>
  );
}
