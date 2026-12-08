import "server-only";
export function localOnly(request: Request): Response | null {
  // No public deployment until coach authentication is implemented.
  if (process.env.VERCEL)
    return Response.json(
      {
        error:
          "Piloto local. Configure autenticacao antes de publicar dados pessoais.",
      },
      { status: 403 },
    );
  const host = request.headers.get("host") || new URL(request.url).host;
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host))
    return Response.json(
      { error: "Acesso restrito ao ambiente local." },
      { status: 403 },
    );
  const origin = request.headers.get("origin");
  if (origin && origin !== `http://${host}` && origin !== `https://${host}`)
    return Response.json({ error: "Origem nao autorizada." }, { status: 403 });
  return null;
}
