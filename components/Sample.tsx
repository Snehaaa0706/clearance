"use client";
import Link from "next/link";
import { useState } from "react";
import type { Guide } from "@/lib/schema";
import { STAGE_LABEL } from "@/lib/schema";
import { BAND_LABEL, band, formatWait, formatWork } from "@/lib/time";

/** One real guide, small enough to play with. The point is that the job changes the answer. */
export function Sample({ name, slug, paths }: Pick<Guide, "name" | "slug" | "paths">) {
  const [i, set] = useState(0);
  const path = paths[i];
  return (
    <aside className="sign sample" aria-label={`Example: ${name}`}>
      <h2>If your agent connects to {name}, what will it do there?</h2>
      <div className="switch">
        {paths.map((p, n) => (
          <button type="button" key={p.key} aria-pressed={n === i} onClick={() => set(n)}>
            {p.goal}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        <p className="verdict">{BAND_LABEL[band(path)]}</p>
        <p>until any customer can connect</p>
        <dl>
          {path.stages.map((s) => (
            <div key={s.key}>
              <dt><i className={`k dot ${s.key}`} aria-hidden="true" />{STAGE_LABEL[s.key]}</dt>
              <dd>{formatWork(s.workMinutes)}{s.waitBasis !== "none" && `, then ${formatWait(s)}`}</dd>
            </div>
          ))}
        </dl>
      </div>
      <Link className="button" href={`/g/${slug}?path=${path.key}`}>Open the {name} guide</Link>
    </aside>
  );
}
