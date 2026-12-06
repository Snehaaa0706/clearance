/**
 * Runs the live agent from the terminal and saves what it writes to .data/.
 * With --queue it works through apps that have no guide yet. That is how the
 * library gets from 8 to 100: generate, read the sources, then move the file
 * into data/guides and add it to lib/library.ts.
 *
 *   npm run investigate -- pipedrive.com
 *   npm run investigate -- --queue 5
 */
import { investigate, NotApplicable } from "../lib/agent";
import { queue, slugify } from "../lib/catalog";
import { getGuide, saveGuide } from "../lib/store";

const args = process.argv.slice(2);
let names = args.filter((a) => !a.startsWith("--"));
if (args[0] === "--queue") {
  const want = Number(args[1]) || 5;
  names = [];
  for (const a of queue) {
    if (names.length >= want) break;
    if (!(await getGuide(slugify(a.name)))) names.push(a.managed ? a.name : a.site);
  }
}
if (!names.length) {
  console.log("Give an app name or website, or --queue 5.");
  process.exit(1);
}
for (const name of names) {
  console.log(`\n${name}`);
  try {
    const g = await investigate(name, (p) => console.log("  ", JSON.stringify(p)));
    await saveGuide(g);
    console.log(`   saved .data/${g.slug}.json in ${g.run!.seconds}s`);
  } catch (e) {
    console.log(e instanceof NotApplicable ? `   no guide: ${e.reason}` : e);
  }
}
