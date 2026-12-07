"use client";
import Link from "next/link";
import { useState } from "react";
import type { Guide, StageKey } from "@/lib/schema";
import { Planner } from "./Planner";

/** One real guide, small enough to play with. */
export function Sample({ name, slug, paths }: Pick<Guide, "name" | "slug" | "paths">) {
  const [[key, until], set] = useState<[string, StageKey]>([paths[0].key, "everyone"]);
  return (
    <aside className="sign sample" aria-label={`Example: ${name}`}>
      <Planner name={name} paths={paths} path={paths.find((p) => p.key === key)!} until={until} pick={(p, u) => set([p, u])}>
        <Link className="button" href={`/g/${slug}?path=${key}&for=${until}`}>Open the {name} guide</Link>
      </Planner>
    </aside>
  );
}
