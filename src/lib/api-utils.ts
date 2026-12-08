import "server-only";
import { z } from "zod";
import { GarminError } from "./garmin/client";
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function readBody<T>(
  request: Request,
  schema: z.ZodType<T>,
): Promise<T> {
  if (Number(request.headers.get("content-length") || 0) > 100000)
    throw new ApiError(413, "Formulario muito grande.");
  let raw: unknown;
  try {
    const text = await request.text();
    if (text.length > 100000)
      throw new ApiError(413, "Formulario muito grande.");
    raw = JSON.parse(text);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(400, "Envie um formulario JSON valido.");
  }
  return schema.parse(raw);
}
export function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
export function apiError(error: unknown) {
  if (error instanceof z.ZodError)
    return json(
      {
        error: error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; "),
      },
      400,
    );
  if (error instanceof ApiError || error instanceof GarminError)
    return json(
      { error: error.message },
      error.status >= 400 && error.status <= 599 ? error.status : 502,
    );
  return json(
    {
      error:
        "Nao foi possivel concluir a operacao. Nenhuma credencial foi exposta. Verifique o banco e o segredo de criptografia.",
    },
    500,
  );
}
