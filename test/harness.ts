import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { sha256 } from "../src/auth/crypto";
import { fakeFiles, files } from "./fake-files";
import { fakePublishing, publishing } from "./fake-zernio-publish";

export const ORIGIN = "http://localhost:8788";
export const call = (path: string, init?: RequestInit) =>
  exports.default.fetch(new Request(`${ORIGIN}${path}`, { redirect: "manual", ...init }));

export const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .filter((c) => !c.endsWith("="))
    .join("; ");

export const form = (data: Record<string, string>, cookie: string) => ({
  method: "POST",
  body: new URLSearchParams(data),
  headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie, Origin: ORIGIN },
});

/** Zernio de mentira. */
export const PABLO = "user-pablo";
export const seen: { url: string; authorization: string | null; body: string }[] = [];

export const CODEX_CIMD = "https://chatgpt.com/oauth/codex/client.json";
export const fake = {
  zernioUser: PABLO,
  zernioFails: false,
  codexStatus: 200,
  missingPost: "",
  views: {} as Record<string, number>,
};

/** Cópia dos campos do documento real do Codex (CIMD), lido em 2026-12-22. */
function codexDocument(url: URL): Response {
  if (fake.codexStatus !== 200) return new Response("bloqueado", { status: fake.codexStatus });
  return Response.json({
    client_id: url.href,
    client_name: "Codex",
    redirect_uris: ["http://127.0.0.1/callback", "http://localhost/callback"],
    application_type: "native",
    token_endpoint_auth_methods_supported: ["none"],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  });
}

/** O pedido de autorização como o Codex faz: loopback em 127.0.0.1, porta sorteada, como ele faz quando o servidor anuncia `iss`. */
export const codexAuthorize = async (clientId: string) =>
  call(
    `/authorize?${new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: "http://127.0.0.1:53817/callback",
      state: "abc",
      scope: "mcp:read offline_access",
      resource: `${ORIGIN}/mcp`,
      code_challenge: await sha256("v".repeat(64)),
      code_challenge_method: "S256",
    })}`,
  );

/** O que cada rota aceita, conferido no Zernio real em 2026-12-22 (catálogo e respostas de erro). */
const CONTRACT: Record<string, { params: string[]; metrics: string[] }> = {
  "/v2/accounts": { params: ["platform"], metrics: [] },
  "/v2/metrics/accounts": {
    params: ["accountId", "fromDate", "toDate", "metrics", "granularity", "cursor"],
    metrics: ["followers", "followersGrowth"],
  },
  "/v2/metrics/insights": {
    params: [
      "accountId",
      "fromDate",
      "toDate",
      "metrics",
      "granularity",
      "platformPostId",
      "cursor",
      "groupBy",
      "breakdown",
    ],
    metrics: [
      "impressions",
      "unique_impressions",
      "clicks",
      "likes",
      "reach",
      "reactions",
      "comments",
      "shares",
      "saves",
      "sends",
      "engagement_rate",
      "organic_followers_gained",
      "paid_followers_gained",
      "page_views_total",
      "follower_demographics",
    ],
  },
};

/** O parâmetro que o Zernio real recusaria, se houver. */
function refused(url: URL): string | null {
  const contract = CONTRACT[url.pathname];
  const q = url.searchParams;
  const unknown = [...q.keys()].find((k) => !contract?.params.includes(k));
  if (unknown) return unknown;
  const metrics = q.get("metrics")?.split(",") ?? [];
  if (metrics.some((m) => !contract?.metrics.includes(m))) return "metrics";
  const daily = q.get("granularity") === "day";
  if (daily && (metrics.includes("followersGrowth") || metrics.includes("reach"))) return "granularity";
  return q.has("platformPostId") && (q.has("fromDate") || q.has("toDate")) ? "platformPostId" : null;
}

const rows = (data: object[], nextCursor: string | null = null) =>
  Response.json({ data, pagination: { nextCursor, hasMore: nextCursor !== null }, meta: { unavailableMetrics: [] } });

const followersOn = (date: string, followers: number) => ({ date, metrics: { followers } });

function fakeFollowers(q: URLSearchParams): Response {
  if (q.get("granularity") === "total")
    return rows([{ date: q.get("fromDate"), metrics: { followers: 102, followersGrowth: 5 } }]);
  // em duas páginas, para exercitar o cursor; 2026-12-16 fica sem dado
  return q.get("cursor")
    ? rows([followersOn("2026-12-15", 102)])
    : rows([followersOn("2026-12-13", 97), followersOn("2026-12-14", 100)], "pagina-2");
}

function fakeZernioApi(url: URL, method: string, body: string, request: Request): Response {
  const published = fakePublishing(url, method, body, request);
  if (published) return published;
  if (fake.zernioFails && url.pathname.startsWith("/v2/metrics"))
    return Response.json(
      { error: { code: "unknown_field", param: "metrics", message: "segredo-no-corpo" } },
      { status: 400 },
    );
  const param = refused(url);
  if (param) return Response.json({ error: { code: "invalid_field_value", param } }, { status: 400 });
  const q = url.searchParams;
  if (url.pathname === "/v2/accounts") {
    const personal = { id: "conta-1", profileId: "prof-1", displayName: "Conta de Teste", isActive: true };
    const page = { id: "conta-page", profileId: "prof-2", displayName: "Page de Teste", isActive: true };
    return rows(publishing.pageAccount ? [page, personal] : [personal]);
  }
  if (url.pathname === "/v2/metrics/accounts") return fakeFollowers(q);
  const postId = q.get("platformPostId");
  if (postId) {
    if (postId === fake.missingPost) return Response.json({ error: { code: "post_not_found" } }, { status: 404 });
    const clicks = postId.endsWith("7540128000000000002") ? 0 : 1;
    return rows([{ date: null, metrics: { impressions: 50, clicks, profileViews: fake.views[postId] ?? 4 } }]);
  }
  if (q.get("granularity") === "day") return rows([{ date: "2026-12-14", metrics: { impressions: 10 } }]);
  return rows([{ date: q.get("fromDate"), metrics: { impressions: 30, reach: 20 } }]);
}

/** O `lnkd.in` real responde 301 com o endereço do post no `Location`. */
const SHORT_LINKS: Record<string, string> = {
  "/p/bom": "https://www.linkedin.com/posts/pessoa_tema-share-7540128000000000001-ab12/?rcm=rastreio",
  "/p/atividade": "https://www.linkedin.com/posts/pessoa_tema-activity-7541095000000000000-ab12/",
  "/p/fora": "https://linkedin.com.atacante.example/posts/x-share-7540128000000000001-ab12",
};

function fakeShortLink(url: URL, redirect: string): Response {
  // seguir o redirecionamento abriria o LinkedIn
  if (redirect !== "manual") throw new Error("redirecionamento seguido");
  const location = SHORT_LINKS[url.pathname];
  return location ? new Response(null, { status: 301, headers: { location } }) : new Response("pagina");
}

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const body = request.method === "POST" || request.method === "PATCH" ? await request.text() : "";
  seen.push({ url: request.url, authorization: request.headers.get("Authorization"), body });
  const auth = "https://zernio.com";

  const file = await fakeFiles(url, request, body);
  if (file) return file;
  if (url.host === "lnkd.in") return fakeShortLink(url, request.redirect);
  if (url.host === "chatgpt.com") return codexDocument(url);
  if (url.href === `${auth}/api/oauth/userinfo`) return Response.json({ sub: fake.zernioUser, name: "tester" });
  if (url.host === "zernio.com" && url.pathname === "/.well-known/oauth-authorization-server")
    return Response.json({
      issuer: auth,
      authorization_endpoint: `${auth}/oauth/authorize`,
      token_endpoint: `${auth}/api/oauth/token`,
      registration_endpoint: `${auth}/api/oauth/register`,
      revocation_endpoint: `${auth}/api/oauth/revoke`,
      response_types_supported: ["code"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
    });
  if (url.pathname === "/api/oauth/register")
    return Response.json({ ...(JSON.parse(body) as object), client_id: "zernio-client" }, { status: 201 });
  if (url.pathname === "/api/oauth/token")
    return Response.json({
      access_token: "zer-access",
      refresh_token: "zer-refresh",
      token_type: "Bearer",
      expires_in: 3600,
    });
  if (url.pathname === "/api/oauth/revoke") return new Response(null, { status: 200 });
  if (url.host === "api.zernio.com" && url.pathname.startsWith("/v2/"))
    return fakeZernioApi(url, request.method, body, request);
  throw new Error(`pedido inesperado: ${request.method} ${url.href}`);
}

beforeEach(() => {
  fake.zernioUser = PABLO;
  fake.zernioFails = false;
  fake.codexStatus = 200;
  fake.missingPost = "";
  fake.views = {};
  publishing.reset();
  files.reset();
  seen.length = 0;
  vi.stubGlobal("fetch", fakeFetch);
});
afterEach(() => vi.unstubAllGlobals());

/** O caminho que o Claude faz: registrar, autorizar, entrar no Zernio, trocar o codigo. */
export async function loginAsClaude() {
  const redirectUri = "http://localhost:3000/callback";
  const registered = (await (
    await call("/oauth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_name: "Claude Code",
        redirect_uris: [redirectUri],
        token_endpoint_auth_method: "none",
      }),
    })
  ).json()) as { client_id: string };
  const verifier = "v".repeat(64);
  const query = new URLSearchParams({
    response_type: "code",
    client_id: registered.client_id,
    redirect_uri: redirectUri,
    state: "abc",
    scope: "mcp:read",
    resource: `${ORIGIN}/mcp`,
    code_challenge: await sha256(verifier),
    code_challenge_method: "S256",
  });
  const consent = await call(`/authorize?${query}`);
  expect(consent.status).toBe(200);
  const handle = match(await consent.text(), /name="handle" value="([^"]+)"/);
  const approved = await call("/authorize", form({ handle, decision: "approve" }, cookiesOf(consent)));
  const zernio = locationOf(approved);
  expect(zernio.host).toBe("zernio.com");
  const callback = await call(`/callback?code=zer-code&state=${zernio.searchParams.get("state")}`, {
    headers: { Cookie: cookiesOf(approved) },
  });
  return { callback, registered, redirectUri, verifier, zernio };
}

export async function claudeToken() {
  const { callback, registered, redirectUri, verifier } = await loginAsClaude();
  const code = locationOf(callback).searchParams.get("code") ?? "";
  const response = await call("/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: registered.client_id,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }),
  });
  return ((await response.json()) as { access_token: string }).access_token;
}

export async function mcp(token: string, method: string, params: object = {}) {
  const response = await call("/mcp", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const raw = await response.text();
  const data = raw.startsWith("{") ? raw : match(raw, /^data: (.*)$/m);
  return JSON.parse(data) as {
    result: { tools: { name: string }[]; content: { text: string }[]; isError?: boolean; structuredContent?: unknown };
  };
}

export const locationOf = (response: Response) => new URL(response.headers.get("Location") ?? "about:blank");
export const match = (text: string, pattern: RegExp) => pattern.exec(text)?.[1] ?? "";

export const toolText = async (token: string, name: string) =>
  (await mcp(token, "tools/call", { name, arguments: {} })).result.content[0]?.text ?? "";

/** Login pela pagina /conexoes, que ja conecta o Zernio. */
export async function webLogin() {
  const start = await call("/conexoes");
  const authorize = locationOf(start);
  const back = await call(`/callback?code=zer-code&state=${authorize.searchParams.get("state")}`, {
    headers: { Cookie: cookiesOf(start) },
  });
  const session = cookiesOf(back);
  const html = await (await call("/conexoes", { headers: { Cookie: session } })).text();
  const csrf = match(html, /name="csrf" value="([^"]+)"/);
  return { start, back, session, csrf, authorize };
}

export const stubOf = (user: string) => env.CONNECTIONS.get(env.CONNECTIONS.idFromName(`zernio-${user}`));
