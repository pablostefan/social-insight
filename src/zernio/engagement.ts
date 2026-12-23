/** Page (métricas, público, reações), curtidas, exclusão de comentário e resposta automática. */
import { type MetricRow, ZernioError } from "./api";
import { ZernioPublished } from "./published";

export const REACTIONS = ["LIKE", "PRAISE", "EMPATHY", "INTEREST", "APPRECIATION", "ENTERTAINMENT"] as const;
export type Reaction = (typeof REACTIONS)[number];

export type Insights = {
  data: (MetricRow & { breakdown?: string | null; dimension?: string | null })[];
  meta?: { unavailableMetrics?: { metric: string }[]; dataDelay?: string | null };
};
export type Reactions = {
  total: number | null;
  data: { reactionType: string; from: { name?: string | null; headline?: string | null } }[];
  pagination?: { hasMore?: boolean; nextCursor?: string | null };
};
export type Organization = { id: string; urn: string; name: string | null; followerCount: number | null };
export type Automation = {
  id: string;
  name: string;
  status: string;
  version: string;
  trigger: {
    type?: string;
    accountId?: string;
    platformPostId?: string | null;
    filter?: { right?: { keywords?: string[]; mode?: string } };
  };
  orTriggers?: unknown[] | null;
  graph?: { nodes?: { id: string; config?: { text?: string | null; variations?: unknown[] | null } }[] };
};
export type AutoReply = { accountId: string; profileId: string; post: string; keywords: string[]; text: string };

const id = encodeURIComponent;

/** Só resposta pública: no LinkedIn não há mensagem privada a partir de comentário. */
function automationBody({ accountId, profileId, post, keywords, text }: AutoReply) {
  const filter = { left: { var: "comment.text" }, op: "matches_text", right: { keywords, mode: "word" } };
  const config = { text, publicReplyPolicy: "always", secondsAfterTrigger: 0 };
  return {
    trigger: { type: "comment.keyword", profileId, accountId, platformPostId: post, filter, entry: ["reply"] },
    graph: { nodes: [{ id: "reply", type: "comments.reply", config }], edges: [] },
  };
}

export class ZernioEngagement extends ZernioPublished {
  insights(params: Record<string, string>): Promise<Insights> {
    return this.get("/metrics/insights", params);
  }

  reactions(accountId: string, postId: string, cursor?: string): Promise<Reactions> {
    const path = `/accounts/${id(accountId)}/posts/${id(postId)}/reactions`;
    return this.get(path, cursor ? { cursor } : {});
  }

  organization(accountId: string, target: { url: string } | { organizationId: string }): Promise<Organization> {
    return this.get(`/accounts/${id(accountId)}/organization-lookups`, target);
  }

  async likePost(accountId: string, postId: string, reaction: Reaction | null): Promise<void> {
    const path = `/accounts/${id(accountId)}/posts/${id(postId)}/like`;
    if (reaction) await this.write("POST", path, { reactionType: reaction });
    else await this.write("DELETE", path);
  }

  async likeComment(commentId: string, reaction: Reaction | null): Promise<void> {
    const body = reaction ? { liked: true, reactionType: reaction } : { liked: false };
    await this.write("PATCH", `/comments/${id(commentId)}`, body);
  }

  async deleteComment(commentId: string): Promise<void> {
    await this.write("DELETE", `/comments/${id(commentId)}`);
  }

  async automations(): Promise<Automation[]> {
    const all: Automation[] = [];
    let cursor: string | undefined;
    for (let turn = 0; turn < 10; turn++) {
      const query = { kind: "comment", include: "graph", limit: "100", ...(cursor && { cursor }) };
      const body = await this.get<{ data: Automation[]; pagination?: { hasMore?: boolean; nextCursor?: string } }>(
        "/automations",
        query,
      );
      all.push(...body.data);
      cursor = body.pagination?.hasMore ? body.pagination.nextCursor : undefined;
      if (!cursor) return all;
    }
    throw new ZernioError("Há automações demais no Zernio para conferir aqui.");
  }

  async createAutomation(name: string, reply: AutoReply): Promise<void> {
    const headers = { "Idempotency-Key": crypto.randomUUID() };
    await this.write("POST", "/automations", { name, ...automationBody(reply) }, headers);
  }

  async updateAutomation(automation: Automation, reply: AutoReply): Promise<void> {
    const headers = { "If-Match": automation.version };
    await this.write("PATCH", `/automations/${id(automation.id)}`, automationBody(reply), headers);
  }

  async setAutomation(automationId: string, action: "pause" | "activate"): Promise<void> {
    await this.write("POST", `/automations/${id(automationId)}/${action}`);
  }

  async deleteAutomation(automationId: string): Promise<void> {
    await this.write("DELETE", `/automations/${id(automationId)}`);
  }
}
