/**
 * Publicação do Zernio de mentira, copiada da documentação v2 (docs.zernio.com/v2, lida em 2026-12-23).
 * É estrita de propósito: campo, rota ou método fora do contrato é recusado.
 */

export const URN = "urn:li:share:7540128000000000009";
export const POST_URL = `https://www.linkedin.com/feed/update/${URN}/`;
export const COMPANY_MENTION = "@[Marca®](urn:li:organization:123)";

type Sent = {
  content: string;
  platforms: { platformOptions?: Record<string, unknown> }[];
  mediaItems?: { type: string; url: string; altText?: string; thumbnail?: string }[];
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
  /** Ações depois de publicar (tentar, editar, apagar, importar). */
  actions: [] as { name: string; body: Record<string, unknown> }[],
  /** Page padrão da conta e Page de um post já publicado. */
  defaultPage: false,
  publishedPage: false,
  failComment: 0,
  /** Segunda conta do Zernio, conectada como a Page. */
  pageAccount: false,
  automations: [] as Record<string, unknown>[],
  commentKeys: [] as (string | null)[],
  jobStatus: "succeeded",
  badMedia: false,
  legs: undefined as { accountId: string; status: string }[] | undefined,
  dimensions: { width: 1200, height: 627 },
  publishedText: "Texto publicado",
  linkFiles: [] as { url: string; filename: string; size: number; mimeType: string }[],
  reset() {
    this.actions.length = 0;
    this.defaultPage = false;
    this.publishedPage = false;
    this.failComment = 0;
    this.pageAccount = false;
    this.automations = [];
    this.commentKeys = [];
    this.jobStatus = "succeeded";
    this.badMedia = false;
    this.legs = undefined;
    this.dimensions = { width: 1200, height: 627 };
    this.publishedText = "Texto publicado";
    this.linkFiles = [];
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
const OPTION_KEYS = [
  "firstComment",
  "documentTitle",
  "organizationUrn",
  "reshareUrl",
  "disableLinkPreview",
  "poll",
  "audience",
  "geoRestriction",
];
const MEDIA_KEYS = ["type", "url", "altText", "thumbnail"];
const MEDIA_TYPES = ["image", "video", "gif", "document"];

const extra = (value: object, allowed: string[]) => Object.keys(value).find((key) => !allowed.includes(key));

function refusedTiming(body: Record<string, unknown>): string | undefined {
  if (body.scheduledFor === undefined) return body.publishNow === true ? undefined : "publishNow";
  if (body.publishNow !== undefined) return "publishNow";
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(String(body.scheduledFor))) return "scheduledFor";
  // o contrato pede um nome IANA
  return Intl.supportedValuesOf("timeZone").concat("UTC").includes(String(body.timezone)) ? undefined : "timezone";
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
  if (publishing.legs) return Response.json({ id: "post-1", status: "partial", platforms: publishing.legs });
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
        error:
          publishing.legStatus === "failed"
            ? { message: "recusado pelo LinkedIn", category: "user_content", source: "platform" }
            : null,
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
      { id: "personal", name: "Conta de Teste", kind: "member", isDefault: !publishing.defaultPage },
      {
        id: "555",
        name: "Page de Teste",
        kind: "organization",
        urn: "urn:li:organization:555",
        isDefault: publishing.defaultPage,
      },
    ],
    pagination: { hasMore: false },
  });

const published = (url: URL) =>
  Response.json({
    data: [
      {
        id: "post-1",
        status: "published",
        content: publishing.publishedText,
        platforms: [
          {
            accountId: "conta-1",
            platformPostId: URN,
            platformPostUrl: POST_URL,
            ...(publishing.publishedPage &&
              url.searchParams.get("include") === "platformOptions" && {
                platformOptions: { organizationUrn: "urn:li:organization:555" },
              }),
          },
        ],
      },
    ],
    pagination: { hasMore: false },
  });

const job = (id: string, result: unknown = { postId: "post-1" }) =>
  Response.json({ id, status: publishing.jobStatus, result, errors: [] }, { status: 202 });

function grouped(q: URLSearchParams): Response {
  const unknown = [...q.keys()].find((k) => !["accountId", "fromDate", "toDate", "groupBy"].includes(k));
  if (unknown) return error(400, "unknown_field", unknown);
  const rows: Record<string, unknown[]> = {
    "dayOfWeek,hour": [{ dayOfWeek: 1, hour: 1, postCount: 2, metrics: { impressions: 10 } }],
    postAge: [{ postAge: "1d", postCount: 2, metrics: { engagement: 0.5 } }],
  };
  const data = rows[q.get("groupBy") ?? ""];
  return data ? Response.json({ data }) : error(400, "invalid_field_value", "groupBy");
}

const UPLOAD_LINK = { id: "link-1", uploadUrl: "https://zernio.com/upload/link-1", expiresAt: "2030-01-01T00:00:00Z" };

function commented(body: Record<string, unknown>, keys: string[]): Response {
  const unknown = extra(body, keys);
  if (unknown) return error(400, "unknown_field", unknown);
  publishing.actions.push({ name: "comment", body });
  return Response.json({ id: "c2", platformCommentId: "2", platform: "linkedin", isReply: false }, { status: 201 });
}

/** Rotas de depois de publicar: cada uma com o corpo exato do contrato. */
function afterPublish(url: URL, method: string, raw: string, key: string | null): Response | undefined {
  const path = url.pathname;
  const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  const call = (keys: string[], name: string, result?: unknown) => {
    const unknown = extra(body, keys);
    if (unknown) return error(400, "unknown_field", unknown);
    publishing.actions.push({ name, body });
    return job(`job-${publishing.actions.length}`, result);
  };
  if (method === "POST" && path === "/v2/posts/post-1/retries") return call([], "retry");
  if (method === "POST" && path === "/v2/posts/post-1/edits") return call(["platform", "accountId", "content"], "edit");
  if (method === "POST" && path === "/v2/posts/post-1/platform-deletions")
    return call(["platform", "accountId"], "delete");
  if (method === "POST" && path === "/v2/accounts/conta-1/external-posts/syncs")
    return call(["url", "postId"], "import", { found: true, post: { platformPostId: URN, platformPostUrl: POST_URL } });
  if (method === "POST" && path === "/v2/media/upload-links")
    return Response.json({ ...UPLOAD_LINK, status: "pending", files: [] }, { status: 201 });
  if (method === "GET" && path === "/v2/media/upload-links/link-1")
    return Response.json({ ...UPLOAD_LINK, status: "completed", files: publishing.linkFiles });
  if (method === "GET" && path === "/v2/comments") {
    const comment = { id: "c1", message: "Bom post", createdTime: "2026-12-23T00:00:00Z", from: { name: "Ana" } };
    return Response.json({ data: [comment], pagination: { hasMore: false, nextCursor: null } });
  }
  if (method === "POST" && path.startsWith("/v2/comments")) {
    publishing.commentKeys.push(key);
    if (publishing.failComment) return error(publishing.failComment, "server_error");
  }
  if (method === "POST" && path === "/v2/comments") return commented(body, ["accountId", "postId", "text"]);
  if (method === "POST" && path === "/v2/comments/c1/replies") return commented(body, ["text", "mentionAuthor"]);
  if (method === "GET" && path === "/v2/metrics/posts") return grouped(url.searchParams);
  if (method === "POST" && path === "/v2/media/validations")
    return Response.json(
      publishing.badMedia
        ? { valid: false, code: "MEDIA_UNDECODABLE", message: "x" }
        : { valid: true, ...publishing.dimensions },
    );
}

function automation(url: URL, method: string, body: Record<string, unknown>): Response {
  const [, , , automationId, action] = url.pathname.split("/");
  if (method === "GET") return Response.json({ data: publishing.automations });
  if (method === "POST" && !automationId) {
    const unknown = extra(body, ["name", "trigger", "graph"]);
    if (unknown) return error(400, "unknown_field", unknown);
    publishing.automations.push({ id: "auto-1", status: "active", version: "1", ...body });
    return Response.json({ id: "auto-1" }, { status: 201 });
  }
  const found = publishing.automations.find((a) => a.id === automationId);
  if (!found) return error(404, "automation_not_found");
  if (method === "DELETE") publishing.automations.length = 0;
  else if (action) found.status = action === "pause" ? "paused" : "active";
  else Object.assign(found, body);
  return Response.json({ id: automationId });
}

function engagement(url: URL, method: string, body: Record<string, unknown>): Response | undefined {
  const path = url.pathname;
  if (path.startsWith("/v2/automations")) return automation(url, method, body);
  if (/\/posts\/[^/]+\/like$/.test(path) || /^\/v2\/comments\/c1$/.test(path)) {
    publishing.actions.push({ name: `${method} ${path.endsWith("like") ? "like" : "comment"}`, body });
    return Response.json({ id: "c1", liked: true });
  }
  if (/\/reactions$/.test(path))
    return Response.json({ total: 1, data: [{ reactionType: "LIKE", from: { urn: "u", name: "Ana|x" } }] });
  if (path.endsWith("/organization-lookups"))
    return Response.json({ id: "9", urn: "urn:li:organization:9", name: "Marca", followerCount: null });
}

/** `undefined`: não é rota de publicação. */
export function fakePublishing(url: URL, method: string, raw: string, request: Request): Response | undefined {
  const path = url.pathname;
  const extraRoute = engagement(url, method, raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
  if (extraRoute) return extraRoute;
  const after = afterPublish(url, method, raw, request.headers.get("Idempotency-Key"));
  if (after) return after;
  if (method === "GET" && path === "/v2/posts") return published(url);
  const post = /^\/v2\/posts\/(post-\d+)$/.exec(path)?.[1];
  if (post && method === "GET") return readPost();
  if (post && (method === "PATCH" || method === "DELETE")) return change(method, post, raw);
  if (method === "GET" && path === "/v2/accounts/conta-1/profile-lookups") return lookup(url);
  if (method === "GET" && path === "/v2/accounts/conta-1/destinations") return destinations();
  if (method === "GET" && path === "/v2/accounts/conta-page/destinations")
    return Response.json({
      data: [{ id: "555", name: "Page de Teste", urn: "urn:li:organization:555", isDefault: true }],
    });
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
