/** Escrita e acompanhamento na API v2 do Zernio (docs.zernio.com/v2). Só `createPost` publica. */
import { BASE, TIMEOUT_MS, ZernioApi, ZernioError } from "./api";

/** O Zernio recusou antes de salvar qualquer coisa: dá para corrigir e tentar de novo. */
export class ZernioRejected extends ZernioError {}

export type PostContent = { accountId: string; text: string; firstComment?: string };
export type ProfileLookup = { displayName?: string; mentionFormat?: string; warning?: string };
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

const postBody = ({ accountId, text, firstComment }: PostContent) => ({
  content: text,
  platforms: [{ platform: "linkedin", accountId, ...(firstComment && { platformOptions: { firstComment } }) }],
  publishNow: true,
});

export class ZernioPublishing extends ZernioApi {
  private async post(path: string, content: PostContent, headers: Record<string, string> = {}) {
    let response: Response;
    try {
      response = await fetch(`${BASE}${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json", ...headers },
        body: JSON.stringify(postBody(content)),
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
    return (await this.post("/posts/validations", content)).json();
  }

  /** Publica agora e devolve o id do post no Zernio. A `Idempotency-Key` impede publicar duas vezes. */
  async createPost(content: PostContent, idempotencyKey: string): Promise<string> {
    const response = await this.post("/posts", content, { "Idempotency-Key": idempotencyKey });
    const { id } = (await response.json().catch(() => ({}))) as { id?: string };
    if (!id) throw new ZernioError("O Zernio não devolveu o id do post.");
    return id;
  }

  async postLeg(postId: string, accountId: string): Promise<PostLeg | undefined> {
    const post = await this.get<{ platforms?: PostLeg[] }>(`/posts/${encodeURIComponent(postId)}`, {});
    return post.platforms?.find((leg) => leg.accountId === accountId) ?? post.platforms?.[0];
  }

  /** `url` já decodificada uma vez; a biblioteca codifica o pedido. */
  lookupProfile(accountId: string, url: string): Promise<ProfileLookup> {
    return this.get(`/accounts/${encodeURIComponent(accountId)}/profile-lookups`, { url });
  }
}
