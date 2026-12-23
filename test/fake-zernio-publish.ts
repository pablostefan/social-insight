/**
 * Publicação do Zernio de mentira, copiada da documentação v2 (docs.zernio.com/v2, lida em 2026-12-23).
 * É estrita de propósito: campo, rota ou método fora do contrato é recusado.
 */

export const URN = "urn:li:share:7540128000000000009";
export const POST_URL = `https://www.linkedin.com/feed/update/${URN}/`;
export const COMPANY_MENTION = "@[Marca®](urn:li:organization:123)";

type Sent = { content: string; platforms: { platformOptions?: { firstComment?: string } }[] };

export const publishing = {
  /** Pedidos aceitos em `POST /v2/posts`, um por chave de idempotência. */
  posts: [] as { body: Sent; key: string }[],
  attempts: [] as { body: Sent; key: string }[],
  validations: [] as Sent[],
  /** Status HTTP que o próximo `POST /v2/posts` deve falhar. */
  failWith: 0,
  issues: [] as { severity: string; code: string; message: string }[],
  legStatus: "published",
  lookupWarning: undefined as string | undefined,
  reset() {
    this.posts.length = 0;
    this.attempts.length = 0;
    this.validations.length = 0;
    this.failWith = 0;
    this.issues = [];
    this.legStatus = "published";
    this.lookupWarning = undefined;
  },
};

const error = (status: number, code: string, param?: string) =>
  Response.json({ error: { code, type: "invalid_request_error", message: code, param } }, { status });

const BODY_KEYS = ["content", "platforms", "publishNow"];
const LEG_KEYS = ["platform", "accountId", "platformOptions"];
const OPTION_KEYS = ["firstComment"];

const extra = (value: object, allowed: string[]) => Object.keys(value).find((key) => !allowed.includes(key));

/** O campo que o Zernio recusaria no corpo de criar ou validar um post. */
function refusedField(body: Record<string, unknown>): string | undefined {
  const legs = body.platforms as Record<string, unknown>[] | undefined;
  if (!Array.isArray(legs) || legs.length === 0) return "platforms";
  if (typeof body.content !== "string" || body.content === "") return "content";
  if (body.publishNow !== true) return "publishNow";
  for (const leg of legs) {
    if (leg.platform !== "linkedin" || typeof leg.accountId !== "string") return "platforms[0]";
    const unknown = extra(leg, LEG_KEYS) ?? extra((leg.platformOptions ?? {}) as object, OPTION_KEYS);
    if (unknown) return unknown;
  }
  return extra(body, BODY_KEYS);
}

function create(body: Sent, key: string | null): Response {
  if (!key) return error(400, "idempotency_key_required");
  publishing.attempts.push({ body, key });
  if (publishing.failWith) return error(publishing.failWith, "server_error");
  if (!publishing.posts.some((p) => p.key === key)) publishing.posts.push({ body, key });
  return Response.json(
    { id: "post-1", status: "pending", platforms: [] },
    { status: 202, headers: { Location: "/v2/jobs/job_post_post-1" } },
  );
}

function readPost(): Response {
  const published = publishing.legStatus === "published";
  return Response.json({
    id: "post-1",
    status: publishing.legStatus,
    platforms: [
      {
        accountId: "conta-1",
        platform: "linkedin",
        status: publishing.legStatus,
        platformPostId: published ? URN : null,
        platformPostUrl: published ? POST_URL : null,
        error: publishing.legStatus === "failed" ? "recusado pelo LinkedIn" : null,
      },
    ],
  });
}

function lookup(url: URL): Response {
  const unknown = [...url.searchParams.keys()].find((k) => k !== "url");
  if (unknown) return error(400, "unknown_field", unknown);
  return Response.json({
    platform: "linkedin",
    urn: "urn:li:organization:123",
    type: "organization",
    displayName: "Marca®",
    mentionFormat: COMPANY_MENTION,
    warning: publishing.lookupWarning,
  });
}

/** `undefined`: não é rota de publicação. */
export function fakePublishing(url: URL, method: string, raw: string, request: Request): Response | undefined {
  const path = url.pathname;
  if (method === "GET" && path === "/v2/posts/post-1") return readPost();
  if (method === "GET" && path === "/v2/accounts/conta-1/profile-lookups") return lookup(url);
  if (!path.startsWith("/v2/posts")) return undefined;
  if (method !== "POST" || (path !== "/v2/posts" && path !== "/v2/posts/validations"))
    return error(404, "route_not_found");
  const body = JSON.parse(raw) as Sent & Record<string, unknown>;
  const field = refusedField(body);
  if (field) return error(400, "unknown_field", field);
  if (path === "/v2/posts") return create(body, request.headers.get("Idempotency-Key"));
  publishing.validations.push(body);
  return Response.json({ valid: !publishing.issues.some((i) => i.severity === "error"), issues: publishing.issues });
}
