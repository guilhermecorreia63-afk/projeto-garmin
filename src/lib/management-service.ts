import "server-only";
import {
  ensureAthletes,
  getAthlete,
  savePhysiologicalAlerts,
} from "./athletes";
import { physiologicalAlerts } from "./consultation";
import { ApiError } from "./api-utils";
export async function requireAthlete(id: string, writable = false) {
  await ensureAthletes();
  const record = await getAthlete(id);
  if (!record) throw new ApiError(404, "Aluno nao encontrado.");
  if (writable && record.profile.demo)
    throw new ApiError(
      400,
      "Este perfil e simulado e somente para demonstracao. Cadastre um aluno real para editar.",
    );
  return record;
}
export async function consultationData(id: string) {
  const record = await requireAthlete(id);
  await savePhysiologicalAlerts(id, physiologicalAlerts(record.athlete));
  return (await getAthlete(id))!;
}
