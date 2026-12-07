import { getGuide } from "@/lib/store";
import { isStage, toMarkdown } from "@/lib/markdown";

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const g = await getGuide(slug);
  if (!g) return new Response("No guide with that name.\n", { status: 404 });
  const url = new URL(req.url);
  const [path, until] = [url.searchParams.get("path") ?? undefined, url.searchParams.get("for")];
  return new Response(toMarkdown(g, new URL(`/g/${slug}${url.search}`, url).href, { path, until: isStage(until) ? until : undefined }), {
    headers: { "content-type": "text/markdown; charset=utf-8" },
  });
}
