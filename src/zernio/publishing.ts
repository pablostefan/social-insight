/** Escrita e acompanhamento na API v2 do Zernio (docs.zernio.com/v2). */
import type { Media } from "../domain/media";
import type { PostOptions } from "../domain/options";
import { SCHEDULE_TIMEZONE } from "../domain/schedule";
import { BASE, TIMEOUT_MS, ZernioApi, ZernioError } from "./api";

/** O Zernio recusou antes de salvar qualquer coisa: dá para corrigir e tentar de novo. */
export class ZernioRejected extends ZernioError {}

export type Destination = { id: string; name: string; urn?: string; isDefault?: boolean };

export type PostContent = PostOptions & {
  accountId: string;
  text: string;
  firstComment?: string;
  media?: Media[];
  documentTitle?: string;
  scheduledFor?: number;
  organizationUrn?: string;
};
export type UploadRequest = { filename: string; contentType: string; size: number };
export type Upload = { id: string; uploadUrl: string; url: string; expiresIn: number };
export type ProfileLookup = { displayName?: string; mentionFormat?: string; warning?: string };
export type Page = { name: string; urn: string };
export type PostLeg = {
  accountId?: string;
  status?: string;
  platformPostId?: string | null;
  platformPostUrl?: string | null;
  error?: unknown;
};
export type Validation = { valid: boolean; issues?: { severity: string; code?: string; message?: string }[] };

/** Status em que nada foi salvo. 409 fica de fora: pode significar "já publicado". */
const REJECTED = new Set([400, 401, 402, 403, 404, 412, 413, 422, 429]);

const mediaItem = (media: Media) => ({
  type: media.type === "image/gif" ? "gif" : media.kind,
  url: media.url,
  ...(media.altText && { altText: media.altText }),
  ...(media.cover && { thumbnail: media.cover.url }),
});

const OPTION_KEYS = [
  "firstComment",
  "documentTitle",
  "organizationUrn",
  "reshareUrl",
  "disableLinkPreview",
  "poll",
  "audience",
  "geoRestriction",
] as const;

function contentBody(content: PostContent) {
  const { accountId, text } = content;
  // um destino por entrada: a mesma conta repete com outra organização
  const targets = content.destinations ?? [{ organizationUrn: content.organizationUrn }];
  const platforms = targets.map(({ organizationUrn }) => {
    const all = { ...content, organizationUrn };
    const platformOptions = Object.fromEntries(OPTION_KEYS.flatMap((k) => (all[k] ? [[k, all[k]]] : [])));
    const options = Object.keys(platformOptions).length ? { platformOptions } : {};
    return { platform: "linkedin", accountId, ...options };
  });
  return { content: text, platforms };
}

const timing = ({ scheduledFor }: PostContent) =>
  scheduledFor === undefined
    ? { publishNow: true }
    : { scheduledFor: new Date(scheduledFor).toISOString(), timezone: SCHEDULE_TIMEZONE };

const postBody = (content: PostContent) => ({
  ...contentBody(content),
  ...(content.media?.length && { mediaItems: content.media.map(mediaItem) }),
  ...timing(content),
});

export class ZernioPublishing extends ZernioApi {
  protected async write(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    let response: Response;
    try {
      response = await fetch(`${BASE}${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json", ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new ZernioError("O Zernio não respondeu.");
    }
    if (response.ok) return response;
    const message = await this.failure(response, path);
    if (REJECTED.has(response.status)) throw new ZernioRejected(message);
    throw new ZernioError(message);
  }

  /** Confere o conteúdo sem criar nada. */
  async validatePost(content: PostContent): Promise<Validation> {
    return (await this.write("POST", "/posts/validations", postBody(content))).json();
  }

  /** Publica ou agenda e devolve o id do post. A `Idempotency-Key` impede criar duas vezes. */
  async createPost(content: PostContent, idempotencyKey: string): Promise<string> {
    const response = await this.write("POST", "/posts", postBody(content), { "Idempotency-Key": idempotencyKey });
    const { id } = (await response.json().catch(() => ({}))) as { id?: string };
    if (!id) throw new ZernioError("O Zernio não devolveu o id do post.");
    return id;
  }

  /**
   * Troca conteúdo e horário de um post agendado. Sem `replaceMedia` o Zernio mantém os arquivos
   * que já copiou (o endereço do envio expira); com ela, a lista vai inteira, mesmo vazia.
   */
  async updatePost(postId: string, content: PostContent, replaceMedia: boolean): Promise<void> {
    const mediaItems = replaceMedia ? { mediaItems: (content.media ?? []).map(mediaItem) } : {};
    const body = { ...contentBody(content), ...mediaItems, ...timing(content) };
    await this.write("PATCH", `/posts/${encodeURIComponent(postId)}`, body);
  }

  /** Apaga um post que ainda não saiu. */
  async deletePost(postId: string): Promise<void> {
    await this.write("DELETE", `/posts/${encodeURIComponent(postId)}`);
  }

  /** Abre um envio de arquivo: devolve o endereço temporário para o `PUT`. */
  async createUpload(file: UploadRequest): Promise<Upload> {
    const headers = { "Idempotency-Key": crypto.randomUUID() };
    return (await this.write("POST", "/media/uploads", file, headers)).json();
  }

  /** Confirma que o arquivo chegou; 404 enquanto não chegou. */
  async completeUpload(uploadId: string): Promise<{ url: string }> {
    return (await this.write("POST", `/media/uploads/${encodeURIComponent(uploadId)}/complete`)).json();
  }

  /** O Zernio baixa o arquivo e confere se é imagem, vídeo ou PDF de verdade. */
  async validateMedia(
    url: string,
  ): Promise<{ valid: boolean; code?: string; width?: number | null; height?: number | null }> {
    return (await this.write("POST", "/media/validations", { url })).json();
  }

  /** Uma entrada por destino desta conta. */
  async postLegs(postId: string, accountId: string): Promise<PostLeg[]> {
    const post = await this.get<{ platforms?: PostLeg[] }>(`/posts/${encodeURIComponent(postId)}`, {});
    const all = post.platforms ?? [];
    const mine = all.filter((leg) => leg.accountId === accountId);
    return mine.length ? mine : all.slice(0, 1);
  }

  /** Onde a conta pode publicar: o perfil e as Pages, com o destino padrão marcado. */
  async linkedInDestinations(accountId: string): Promise<Destination[]> {
    const path = `/accounts/${encodeURIComponent(accountId)}/destinations`;
    const all: Destination[] = [];
    let cursor: string | undefined;
    // a lista é paginada; poucas voltas bastam para as Pages de uma pessoa
    for (let turn = 0; turn < 10; turn++) {
      const body = await this.get<{ data: Destination[]; pagination?: { hasMore?: boolean; nextCursor?: string } }>(
        path,
        cursor ? { cursor } : {},
      );
      all.push(...body.data);
      cursor = body.pagination?.hasMore ? body.pagination.nextCursor : undefined;
      if (!cursor) break;
    }
    return all;
  }

  /** Page que a conta administra, pelo número dela. */
  async linkedInPage(accountId: string, id: string): Promise<Page> {
    const found = await this.linkedInDestinations(accountId);
    const page = found.find((d) => d.id === id && d.urn?.startsWith("urn:li:organization:"));
    if (!page?.urn) throw new ZernioError(`Sua conta não administra a Page ${id}.`);
    return { name: page.name, urn: page.urn };
  }

  /** `url` já decodificada uma vez; a biblioteca codifica o pedido. */
  lookupProfile(accountId: string, url: string): Promise<ProfileLookup> {
    return this.get(`/accounts/${encodeURIComponent(accountId)}/profile-lookups`, { url });
  }
}
