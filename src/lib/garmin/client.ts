import "server-only";
const HOST = "https://personal.connectapi.garmin.com";
export class GarminError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function createGarminClient(apiKey: string) {
  let cached: { token: string; expires: number } | null = null;
  let pending: Promise<string> | null = null;
  async function obtainToken(): Promise<string> {
    if (cached && cached.expires > Date.now()) return cached.token;
    if (pending) return pending;
    pending = (async () => {
      const key = apiKey.trim();
      if (!key)
        throw new GarminError(
          400,
          "Cadastre a chave Garmin na ficha do aluno antes de sincronizar.",
        );
      let response: Response;
      try {
        response = await fetch(
          `${HOST}/personalapitoken-service/personal-api/personal-api-key/token`,
          {
            method: "POST",
            headers: { Authorization: `ApiKey ${key}` },
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.timeout(15000),
          },
        );
      } catch {
        throw new GarminError(
          502,
          "Nao foi possivel conectar a Garmin. Tente novamente mais tarde.",
        );
      }
      if (!response.ok)
        throw new GarminError(
          response.status,
          response.status === 429
            ? "Limite Garmin atingido. Aguarde antes de tentar novamente."
            : "A Garmin recusou a autenticacao. Verifique a validade da chave.",
        );
      const raw = (await response.text()).trim();
      let token: unknown = raw;
      try {
        const parsed = JSON.parse(raw);
        token =
          typeof parsed === "string"
            ? parsed
            : (parsed.access_token ?? parsed.accessToken);
      } catch {
        /* Personal API returns a plain-text token. */
      }
      if (typeof token !== "string" || !token || /\s/.test(token))
        throw new GarminError(
          502,
          "Resposta de autenticacao Garmin inesperada.",
        );
      cached = { token, expires: Date.now() + 10 * 60 * 1000 };
      return token;
    })().finally(() => {
      pending = null;
    });
    return pending;
  }
  async function garminGet(path: string, retryAuth = true): Promise<unknown> {
    if (!path.startsWith("/") || path.startsWith("//"))
      throw new Error("Endpoint invalido");
    const token = await obtainToken();
    let response: Response;
    try {
      response = await fetch(`${HOST}${path}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new GarminError(
        502,
        "Falha de rede ao consultar a Garmin. Dados anteriores preservados.",
      );
    }
    if (response.status === 401 && retryAuth) {
      cached = null;
      return garminGet(path, false);
    }
    if (!response.ok)
      throw new GarminError(
        response.status,
        response.status === 429
          ? "Limite Garmin atingido. Dados anteriores preservados."
          : `Consulta Garmin indisponivel (HTTP ${response.status}).`,
      );
    try {
      return await response.json();
    } catch {
      throw new GarminError(502, "Formato de resposta Garmin inesperado.");
    }
  }
  async function downloadOriginal(
    activityId: string,
    retryAuth = true,
  ): Promise<Uint8Array> {
    if (!/^\d{1,20}$/.test(activityId))
      throw new GarminError(400, "Identificador Garmin inválido.");
    const token = await obtainToken();
    let response: Response;
    try {
      response = await fetch(
        `${HOST}/download-service/files/activity/${activityId}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(30000),
        },
      );
    } catch {
      throw new GarminError(
        502,
        "Original Garmin indisponível. Dados salvos preservados.",
      );
    }
    if (response.status === 401 && retryAuth) {
      cached = null;
      return downloadOriginal(activityId, false);
    }
    if (!response.ok)
      throw new GarminError(
        response.status,
        `Original Garmin indisponível (HTTP ${response.status}).`,
      );
    const maximum = 25 * 1024 * 1024;
    if (Number(response.headers.get("content-length") || 0) > maximum) {
      await response.body?.cancel();
      throw new GarminError(
        413,
        "Original da atividade excede o limite seguro.",
      );
    }
    const reader = response.body?.getReader();
    if (!reader) throw new GarminError(502, "Original da atividade vazio.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maximum) {
          await reader.cancel();
          throw new GarminError(
            413,
            "Original da atividade excede o limite seguro.",
          );
        }
        chunks.push(value);
      }
    } catch (error) {
      if (error instanceof GarminError) throw error;
      throw new GarminError(
        502,
        "Leitura do original interrompida. Dados anteriores preservados.",
      );
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  }
  return { get: garminGet, downloadOriginal };
}
