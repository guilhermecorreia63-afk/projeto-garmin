import { athleteView } from "@/lib/access-links";
import { json } from "@/lib/api-utils";

export const runtime = "nodejs";
export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const data = await athleteView(token);
    if (!data) return json({ error: "Link inválido ou expirado." }, 404);
    return Response.json(data, {
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch {
    return json({ error: "Não foi possível validar o link." }, 500);
  }
}
