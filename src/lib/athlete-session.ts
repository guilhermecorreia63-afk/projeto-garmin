import "server-only";
import { ApiError } from "./api-utils";
import { athleteAccountIsActive } from "./athlete-accounts";
import { athleteRequestSession } from "./coach-auth";
export async function requireAthleteSession(request: Request) {
  const session = athleteRequestSession(request);
  if (
    !session ||
    !(await athleteAccountIsActive(session.accountId, session.athleteId,session.issuedAt))
  )
    throw new ApiError(
      401,
      "Entre com seu usuário e senha para acessar o perfil.",
    );
  return session;
}
