import { forApi } from "@/lib/api";
import { getGuide } from "@/lib/store";

export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const g = await getGuide((await params).slug);
  return g ? Response.json(forApi(g)) : Response.json({ error: "No guide with that name." }, { status: 404 });
}
