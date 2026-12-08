import { cookies } from "next/headers";
import { athleteSessionWorkoutAnalysis } from "@/lib/access-links";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
};
export async function GET(
  _request: Request,
  context: { params: Promise<{ activityId: string }> },
) {
  try {
    const token = (await cookies()).get("coachpulse_athlete_access")?.value;
    if (!token)
      return Response.json(
        { error: "Acesse seu perfil com o código individual." },
        { status: 401, headers },
      );
    const { activityId } = await context.params;
    const data = await athleteSessionWorkoutAnalysis(activityId, token);
    return data
      ? Response.json(data, { headers })
      : Response.json(
          { error: "Atividade indisponível neste acesso." },
          { status: 404, headers },
        );
  } catch {
    return Response.json(
      { error: "Análise indisponível." },
      { status: 503, headers },
    );
  }
}
