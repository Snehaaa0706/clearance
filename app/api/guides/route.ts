import { findGuide, forList } from "@/lib/api";
import { library } from "@/lib/library";
import { recentGuides } from "@/lib/store";

/** Every guide in short. With ?q=, which guide that name or web address means. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q")?.trim().slice(0, 100);
  if (q) {
    const g = await findGuide(q);
    return g ? Response.json({ slug: g.slug }) : Response.json({ error: "No guide for that yet." }, { status: 404 });
  }
  return Response.json([...library, ...(await recentGuides(30))].map(forList));
}
