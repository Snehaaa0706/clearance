/**
 * Re-opens every page the library cites and looks for each line.
 * Run it weekly. A missing line usually means the provider changed a rule.
 *
 *   npm run check:library
 *   npm run check:library -- slack gmail
 */
import { library } from "../lib/library";
import { normalise } from "../lib/verify";

const only = process.argv.slice(2);
const facts = library
  .filter((g) => !only.length || only.includes(g.slug))
  .flatMap((g) => g.facts.filter((f) => f.from === "page").map((f) => ({ ...f, slug: g.slug })));
const urls = [...new Set(facts.map((f) => f.url))];
const strip = (html: string) =>
  html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(amp|lt|gt|quot|nbsp|#39|#x27|rsquo|ndash);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", "#39": "'", "#x27": "'", rsquo: "'", ndash: "-" })[e as string]!);
// Tags become spaces, so "<b>10</b>," turns into "10 ,". Compare without any spaces.
const squash = (s: string) => normalise(s).replace(/ /g, "");

let missing = 0;
let unread = 0;
for (const url of urls) {
  const mine = facts.filter((f) => f.url === url);
  let text = "";
  try {
    const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (clearance source check)" }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    text = squash(strip(await res.text()));
  } catch (e) {
    unread += mine.length;
    console.log(`?  ${url}  ${(e as Error).message}`);
    continue;
  }
  const gone = mine.filter((f) => !text.includes(squash(f.anchor!)));
  if (gone.length === mine.length && text.length < 4000) {
    // Almost no text came back, so the page builds itself in the browser.
    unread += mine.length;
    console.log(`?  ${url}  needs a browser to read`);
    continue;
  }
  for (const f of gone) console.log(`X  ${f.slug} ${f.id}: "${f.anchor}"\n   ${url}`);
  missing += gone.length;
}
console.log(`\n${facts.length} lines on ${urls.length} pages: ${facts.length - missing - unread} found, ${missing} missing, ${unread} need a person to look.`);
process.exitCode = missing ? 1 : 0;
