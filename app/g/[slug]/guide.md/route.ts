import { getGuide } from "@/lib/store";
import { toMarkdown } from "@/lib/markdown";

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const g = await getGuide(slug);
  if (!g) return new Response("No guide with that name.\n", { status: 404 });
  return new Response(toMarkdown(g, new URL(`/g/${slug}`, req.url).href), {
    headers: { "content-type": "text/markdown; charset=utf-8" },
  });
}
