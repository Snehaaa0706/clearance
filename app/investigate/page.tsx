import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Live } from "@/components/Live";

export const metadata: Metadata = { title: "Researching", robots: { index: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string | string[]; again?: string }> }) {
  const { q, again } = await searchParams;
  const query = (Array.isArray(q) ? q[0] : q)?.trim().slice(0, 100);
  if (!query) redirect("/");
  return (
    <div className="guide">
      <h1>{query}</h1>
      <p className="headline">Not in the library yet, so an agent is working it out now.</p>
      <Live key={query} query={query} again={again === "1"} />
    </div>
  );
}
