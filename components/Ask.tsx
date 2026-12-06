"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function Ask({ names }: { names: { name: string; slug: string }[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const v = q.trim();
    if (!v) return;
    const hit = names.find((n) => n.name.toLowerCase() === v.toLowerCase());
    router.push(hit ? `/g/${hit.slug}` : `/investigate?q=${encodeURIComponent(v)}`);
  };
  return (
    <form className="ask" onSubmit={go} role="search">
      <label htmlFor="q">Which app do your users need to connect?</label>
      <div>
        <input id="q" value={q} onChange={(e) => setQ(e.target.value)} list="apps" placeholder="Name or website, e.g. Shopify or pipedrive.com" maxLength={100} autoComplete="off" />
        <datalist id="apps">
          {names.map((n) => (
            <option key={n.slug} value={n.name} />
          ))}
        </datalist>
        <button type="submit">Get the guide</button>
      </div>
    </form>
  );
}
