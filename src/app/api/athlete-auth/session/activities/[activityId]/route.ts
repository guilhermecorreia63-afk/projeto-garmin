import { cookies } from "next/headers";
import { athleteCookieName, verifyAthleteSession } from "@/lib/coach-auth";
import { athleteAccountIsActive } from "@/lib/athlete-accounts";
import { readWorkoutAnalysis } from "@/lib/workout-analysis-service";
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
    const token = (await cookies()).get(athleteCookieName)?.value;
    const session = verifyAthleteSession(token);
    if (
      !session ||
      !(await athleteAccountIsActive(session.accountId, session.athleteId,session.issuedAt))
    )
      return Response.json(
        { error: "Entre com seu usuário e senha." },
        { status: 401, headers },
      );
    const { activityId } = await context.params;
    const data = await readWorkoutAnalysis(session.athleteId, activityId, true);
    return data
      ? Response.json(data, { headers })
      : Response.json(
          { error: "Atividade não encontrada." },
          { status: 404, headers },
        );
  } catch {
    return Response.json(
      { error: "Análise indisponível." },
      { status: 503, headers },
    );
  }
}
