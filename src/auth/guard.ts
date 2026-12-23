import type { Env } from "../env";

/** Rotas de login: abertas a qualquer um, e as de registro gravam no KV. */
const LOGIN_ROUTES = ["/authorize", "/callback", "/oauth/register", "/oauth/token"];

const isLocal = (url: URL) => url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);

/** Recusa antes de qualquer trabalho: endereço errado ou pedidos de login demais do mesmo IP. */
export async function guard(request: Request, env: Env): Promise<Response | undefined> {
  const url = new URL(request.url);
  const publicUrl = URL.canParse(env.PUBLIC_URL) ? new URL(env.PUBLIC_URL) : undefined;
  if (!publicUrl || (publicUrl.protocol !== "https:" && !isLocal(publicUrl)))
    return new Response("Servidor sem PUBLIC_URL válida", { status: 500 });
  // publicado, só o próprio endereço em https: nada por http nem por endereço alternativo
  if (publicUrl.protocol === "https:" && url.origin !== publicUrl.origin)
    return new Response("Não encontrado", { status: 404 });
  // o cabeçalho é posto pela Cloudflare; o contador é aproximado e por data center
  const ip = request.headers.get("CF-Connecting-IP");
  if (ip && LOGIN_ROUTES.includes(url.pathname) && !(await env.LOGIN_LIMIT.limit({ key: ip })).success)
    return new Response("Muitas tentativas. Espere um minuto.", { status: 429, headers: { "Retry-After": "60" } });
  return undefined;
}
