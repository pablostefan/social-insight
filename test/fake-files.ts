/** Envio de arquivos do Zernio, o armazenamento e um site público, todos de mentira. */

export const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array<number>(60).fill(1)]);
export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...new Array<number>(60).fill(2)]);
export const PDF = new TextEncoder().encode(`%PDF-1.7\n${"x".repeat(60)}`);
export const MP4 = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode("ftypisom"), ...new Array(60).fill(3)]);

const STORAGE = "armazenamento.exemplo.com";

export const files = {
  /** Bytes guardados, por id de envio. */
  stored: new Map<string, Uint8Array>(),
  /** Arquivos do site público: caminho para bytes, ou redirecionamento. */
  site: new Map<string, Uint8Array | string>(),
  uploads: [] as { filename: string; contentType: string; size: number }[],
  reset() {
    this.stored.clear();
    this.site.clear();
    this.uploads.length = 0;
  },
};

const refused = (status: number, code: string) => Response.json({ error: { code } }, { status });

const sized = (bytes: Uint8Array) =>
  new Response(bytes.slice(), { headers: { "Content-Length": String(bytes.length) } });

function startUpload(request: Request, body: string): Response {
  if (!request.headers.get("Idempotency-Key")) return refused(400, "idempotency_key_required");
  const file = JSON.parse(body) as (typeof files.uploads)[number];
  if (Object.keys(file).sort().join() !== "contentType,filename,size") return refused(400, "unknown_field");
  files.uploads.push(file);
  const id = `up-${files.uploads.length}`;
  const url = `https://${STORAGE}/${id}`;
  return Response.json({ id, uploadUrl: `${url}?assinado=1`, url, expiresIn: 3600 }, { status: 201 });
}

function complete(id: string): Response {
  return files.stored.has(id)
    ? Response.json({ id, url: `https://${STORAGE}/${id}`, status: "completed" })
    : refused(404, "not_found");
}

async function storage(url: URL, request: Request): Promise<Response> {
  const id = url.pathname.slice(1);
  if (request.method === "PUT") {
    files.stored.set(id, new Uint8Array(await request.arrayBuffer()));
    return new Response(null, { status: 200 });
  }
  const bytes = files.stored.get(id);
  return bytes ? sized(bytes) : new Response(null, { status: 404 });
}

/** `undefined`: não é pedido de arquivo. */
export async function fakeFiles(url: URL, request: Request, body: string): Promise<Response | undefined> {
  if (url.host === STORAGE) return storage(url, request);
  if (url.host === "site.exemplo.com") {
    const found = files.site.get(url.pathname);
    if (typeof found === "string") return new Response(null, { status: 302, headers: { Location: found } });
    return found ? sized(found) : new Response(null, { status: 404 });
  }
  if (url.host !== "api.zernio.com" || request.method !== "POST") return undefined;
  if (url.pathname === "/v2/media/uploads") return startUpload(request, body);
  const id = /^\/v2\/media\/uploads\/([^/]+)\/complete$/.exec(url.pathname)?.[1];
  return id ? complete(id) : undefined;
}
