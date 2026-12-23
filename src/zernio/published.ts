/** Depois de publicar: tentar de novo, editar, apagar, importar e envio por link (API v2). */
import { ZernioError } from "./api";
import { ZernioPublishing } from "./publishing";

/** Quantas vezes e de quanto em quanto tempo perguntamos por um trabalho. */
const JOB_TRIES = 6;
export const JOB_WAIT_MS = 1500;

export type Job = {
  id: string;
  status: "queued" | "running" | "succeeded" | "failed";
  result?: {
    found?: boolean | null;
    post?: { platformPostId?: string | null; platformPostUrl?: string | null } | null;
    warning?: { code: string; message: string };
  } | null;
  errors?: { code?: string; message?: string }[];
};
export type ZernioPost = {
  id: string;
  status: string;
  content: string | null;
  scheduledFor?: string;
  platforms: {
    accountId?: string;
    platformPostId?: string | null;
    platformPostUrl?: string | null;
    customContent?: string | null;
    platformOptions?: { organizationUrn?: string } | null;
  }[];
};
export type UploadLink = {
  id: string;
  uploadUrl: string;
  status: "pending" | "completed" | "expired";
  files: { url: string; filename: string; size: number; mimeType: string }[];
  expiresAt: string;
};
export type Comment = {
  id: string;
  message: string;
  createdTime: string;
  from?: { name?: string | null; isOwner?: boolean };
  replies?: Comment[];
};
export type Comments = { data: Comment[]; pagination?: { hasMore?: boolean; nextCursor?: string | null } };
type Posts = { data: ZernioPost[]; pagination?: { hasMore?: boolean; nextCursor?: string | null } };

export type NewComment = {
  accountId: string;
  postId: string;
  text: string;
  commentId?: string;
  mentionAuthor?: boolean;
};

const id = encodeURIComponent;

export class ZernioPublished extends ZernioPublishing {
  private async start(path: string, body?: unknown): Promise<Job> {
    const response = await this.write("POST", path, body, { "Idempotency-Key": crypto.randomUUID() });
    const job = (await response.json().catch(() => ({}))) as Job;
    if (!job.id) throw new ZernioError("O Zernio não devolveu o trabalho. Confira antes de repetir.");
    return job;
  }

  /**
   * Espera o trabalho por poucos segundos; pode voltar ainda em andamento. O Zernio já aceitou a
   * ação, então uma falha ao consultar não pode parecer que nada aconteceu.
   */
  async settle(job: Job): Promise<Job> {
    let current = job;
    for (let turn = 0; turn < JOB_TRIES && ["queued", "running"].includes(current.status); turn++) {
      await new Promise((done) => setTimeout(done, JOB_WAIT_MS));
      const next = await this.get<Job>(`/jobs/${id(current.id)}`, {}).catch((error) => {
        if (error instanceof ZernioError) return null;
        throw error;
      });
      if (!next) break;
      current = next;
    }
    return current;
  }

  retryPost(postId: string) {
    return this.start(`/posts/${id(postId)}/retries`, {});
  }

  editPost(postId: string, accountId: string, content: string) {
    return this.start(`/posts/${id(postId)}/edits`, { platform: "linkedin", accountId, content });
  }

  unpublishPost(postId: string, accountId: string) {
    return this.start(`/posts/${id(postId)}/platform-deletions`, { platform: "linkedin", accountId });
  }

  importPost(accountId: string, target: { url: string } | { postId: string }) {
    return this.start(`/accounts/${id(accountId)}/external-posts/syncs`, target);
  }

  async comments(accountId: string, postId: string, cursor?: string): Promise<Comments> {
    return this.get<Comments>("/comments", { accountId, postId, limit: "50", ...(cursor && { cursor }) });
  }

  /** Sem `commentId`, comenta no post; com ele, responde naquele comentário. */
  async comment(
    { accountId, postId, text, commentId, mentionAuthor }: NewComment,
    idempotencyKey: string,
  ): Promise<void> {
    const headers = { "Idempotency-Key": idempotencyKey };
    if (commentId)
      await this.write(
        "POST",
        `/comments/${id(commentId)}/replies`,
        { text, ...(mentionAuthor && { mentionAuthor }) },
        headers,
      );
    else await this.write("POST", "/comments", { accountId, postId, text }, headers);
  }

  async listPosts(params: Record<string, string>): Promise<Posts> {
    return this.get<Posts>("/posts", { limit: "100", platform: "linkedin", ...params });
  }

  async createUploadLink(): Promise<UploadLink> {
    const headers = { "Idempotency-Key": crypto.randomUUID() };
    return (await this.write("POST", "/media/upload-links", undefined, headers)).json();
  }

  uploadLink(linkId: string): Promise<UploadLink> {
    return this.get(`/media/upload-links/${id(linkId)}`, {});
  }
}
