/**
 * Publicação do Zernio de mentira, copiada da documentação v2 (docs.zernio.com/v2, lida em 2026-12-23).
 * É estrita de propósito: campo, rota ou método fora do contrato é recusado.
 */

export const URN = "urn:li:share:7540128000000000009";
export const POST_URL = `https://www.linkedin.com/feed/update/${URN}/`;
export const COMPANY_MENTION = "@[Marca®](urn:li:organization:123)";

type Sent = {
  content: string;
  platforms: { platformOptions?: { firstComment?: string; documentTitle?: string; organizationUrn?: string } }[];
  mediaItems?: { type: string; url: string; altText?: string }[];
  scheduledFor?: string;
  timezone?: string;
};

export const publishing = {
  /** Pedidos aceitos em `POST /v2/posts`, um por chave de idempotência. */
  posts: [] as { body: Sent; key: string }[],
  attempts: [] as { body: Sent; key: string }[],
  validations: [] as Sent[],
  updates: [] as { id: string; body: Sent }[],
  deleted: [] as string[],
  /** Status HTTP que o próximo `PATCH` ou `DELETE` deve falhar. */
  failChange: 0,
  /** Status HTTP que o próximo `POST /v2/posts` deve falhar. */
  failWith: 0,
  issues: [] as { severity: string; code: string; message: string }[],
  legStatus: "published",
  lookupWarning: undefined as string | undefined,
  reset() {
    this.posts.length = 0;
    this.attempts.length = 0;
    this.validations.length = 0;
    this.updates.length = 0;
    this.deleted.length = 0;
    this.failChange = 0;
    this.failWith = 0;
    this.issues = [];
    this.legStatus = "published";
    this.lookupWarning = undefined;
  },
};

const error = (status: number, code: string, param?: string) =>
  Response.json({ error: { code, type: "invalid_request_error", message: code, param } }, { status });

const BODY_KEYS = ["content", "platforms", "publishNow", "scheduledFor", "timezone", "mediaItems"];
const LEG_KEYS = ["platform", "accountId", "platformOptions"];
const OPTION_KEYS = ["firstComment", "documentTitle", "organizationUrn"];
const MEDIA_KEYS = ["type", "url", "altText"];
const MEDIA_TYPES = ["image", "video", "gif", "document"];

const extra = (value: object, allowed: string[]) => Object.keys(value).find((key) => !allowed.includes(key));

function refusedTiming(body: Record<string, unknown>): string | undefined {
  if (body.scheduledFor === undefined) return body.publishNow === true ? undefined : "publishNow";
  if (body.publishNow !== undefined) return "publishNow";
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(String(body.scheduledFor))) return "scheduledFor";
  return body.timezone === "America/Sao_Paulo" ? undefined : "timezone";
}

function refusedMedia(items: Record<string, unknown>[] = []): string | undefined {
  const bad = items.find((m) => !MEDIA_TYPES.includes(String(m.type)) || !String(m.url).startsWith("https://"));
  return bad ? "mediaItems" : items.map((m) => extra(m, MEDIA_KEYS)).find(Boolean);
}

/** O campo que o Zernio recusaria no corpo de criar, validar ou alterar um post. */
function refusedField(body: Record<string, unknown>): string | undefined {
  const legs = body.platforms as Record<string, unknown>[] | undefined;
  if (!Array.isArray(legs) || legs.length === 0) return "platforms";
  if (typeof body.content !== "string" || body.content === "") return "content";
  for (const leg of legs) {
    if (leg.platform !== "linkedin" || typeof leg.accountId !== "string") return "platforms[0]";
    const unknown = extra(leg, LEG_KEYS) ?? extra((leg.platformOptions ?? {}) as object, OPTION_KEYS);
    if (unknown) return unknown;
  }
  return refusedTiming(body) ?? refusedMedia(body.mediaItems as never) ?? extra(body, BODY_KEYS);
}

function create(body: Sent, key: string | null): Response {
  if (!key) return error(400, "idempotency_key_required");
  publishing.attempts.push({ body, key });
  if (publishing.failWith) return error(publishing.failWith, "server_error");
  if (!publishing.posts.some((p) => p.key === key)) publishing.posts.push({ body, key });
  const id = `post-${publishing.posts.length}`;
  return body.scheduledFor
    ? Response.json({ id, status: "scheduled", scheduledFor: body.scheduledFor }, { status: 201 })
    : Response.json(
        { id, status: "pending", platforms: [] },
        { status: 202, headers: { Location: `/v2/jobs/job_post_${id}` } },
      );
}

function change(method: string, id: string, raw: string): Response {
  if (publishing.failChange) return error(publishing.failChange, "server_error");
  if (method === "DELETE") {
    if (publishing.deleted.includes(id)) return error(404, "post_not_found");
    publishing.deleted.push(id);
    return Response.json({ id, deleted: true });
  }
  const body = JSON.parse(raw) as Sent & Record<string, unknown>;
  const field = refusedField(body);
  if (field) return error(400, "unknown_field", field);
  publishing.updates.push({ id, body });
  return Response.json({ id, status: "scheduled" });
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

const destinations = () =>
  Response.json({
    data: [
      { id: "personal", name: "Conta de Teste", kind: "member" },
      { id: "555", name: "Page de Teste", kind: "organization", urn: "urn:li:organization:555" },
    ],
    pagination: { hasMore: false },
  });

/** `undefined`: não é rota de publicação. */
export function fakePublishing(url: URL, method: string, raw: string, request: Request): Response | undefined {
  const path = url.pathname;
  const post = /^\/v2\/posts\/(post-\d+)$/.exec(path)?.[1];
  if (post && method === "GET") return readPost();
  if (post && (method === "PATCH" || method === "DELETE")) return change(method, post, raw);
  if (method === "GET" && path === "/v2/accounts/conta-1/profile-lookups") return lookup(url);
  if (method === "GET" && path === "/v2/accounts/conta-1/destinations") return destinations();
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
