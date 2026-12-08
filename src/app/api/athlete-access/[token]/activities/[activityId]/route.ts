import { athleteWorkoutAnalysis } from "@/lib/access-links";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
};
export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string; activityId: string }> },
) {
  try {
    const { token, activityId } = await context.params;
    const data = await athleteWorkoutAnalysis(token, activityId);
    return data
      ? Response.json(data, { headers })
      : Response.json(
          { error: "Link ou atividade indisponível." },
          { status: 404, headers },
        );
  } catch {
    return Response.json(
      { error: "Análise indisponível." },
      { status: 503, headers },
    );
  }
}
