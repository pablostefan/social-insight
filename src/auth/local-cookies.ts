/**
 * No computador o servidor roda em http://localhost, e o Safari não guarda cookie `Secure` nem `__Host-`
 * fora de HTTPS. Só nesse caso o cookie sai com outro nome e sem `Secure`, e volta ao nome original na
 * leitura, para o resto do código (inclusive o provedor OAuth, que exige `__Host-`) não mudar.
 * Em qualquer endereço HTTPS nada é alterado.
 */
const HOST = "__Host-";
const LOCAL = "local-";

const isLoopbackHttp = (url: string) => {
  const { protocol, hostname } = new URL(url);
  return protocol === "http:" && (hostname === "localhost" || hostname === "127.0.0.1");
};

export async function withLocalCookies(
  request: Request,
  publicUrl: string,
  handle: (request: Request) => Response | Promise<Response>,
): Promise<Response> {
  if (!isLoopbackHttp(publicUrl) || !isLoopbackHttp(request.url)) return handle(request);

  const incoming = request.headers.get("Cookie");
  let inner = request;
  if (incoming) {
    const headers = new Headers(request.headers);
    headers.set(
      "Cookie",
      incoming
        .split(";")
        .map((part) => part.trim())
        .map((part) => (part.startsWith(LOCAL) ? HOST + part.slice(LOCAL.length) : part))
        .join("; "),
    );
    inner = new Request(request, { headers });
  }

  const response = await handle(inner);
  const cookies = response.headers.getSetCookie();
  if (cookies.length === 0) return response;
  const headers = new Headers(response.headers);
  headers.delete("Set-Cookie");
  for (const value of cookies) headers.append("Set-Cookie", value.replace(HOST, LOCAL).replace("; Secure", ""));
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
