/** `curtir` e `apagar_comentario`: mudam algo público, com aprovação e limite diário. */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { approvalHash, formatApprovalMessage } from "../domain/drafts";
import { quoted } from "../domain/text";
import type { Props } from "../env";
import { REACTIONS, type Reaction } from "../zernio/engagement";
import { choice, confirm, type PublishingOptions } from "./approval";
import { findComment, ON_PAGE, openPost } from "./comments";
import { CHAT_FIELD } from "./publishing";
import { type Context, guard, limited, ok, zernioPublishing } from "./shared";

const LIKE = choice("Confirmar", "Cancelar", "Aplicar esta reação?");
const DELETE = choice("Apagar", "Manter", "Apagar este comentário? Não dá para desfazer.");
const POST = z.string().min(1).max(2000).describe("Link, URN ou apelido do post");
const COMMENT_ID = z.string().min(1).max(500).describe("Id do comentário, de listar_comentarios");

type Deps = { context: Context; props: Props; opts: PublishingOptions };
type Like = { post: string; pagina?: string; comentario?: string; reacao?: Reaction; desfazer?: boolean };

async function likeProposal(context: Context, { post, pagina, comentario, reacao = "LIKE", desfazer }: Like) {
  const opened = await openPost(context, post, pagina, "escrever");
  const target = comentario ? await findComment(opened, comentario) : undefined;
  const reaction = desfazer ? null : reacao;
  const what = target ? `o comentário "${quoted(target.message, 300)}" do post ${opened.urn}` : `o post ${opened.urn}`;
  const action = reaction ? `REAGIR (${reaction}) a ${what}` : `RETIRAR a reação de ${what}`;
  const api = await zernioPublishing(context);
  const message = () =>
    formatApprovalMessage({ action, account: opened.account.name, text: "(sem texto)", warnings: [] });
  const run = () =>
    limited(context, "curtir", async () => {
      if (comentario) await api.likeComment(comentario, reaction);
      else await api.likePost(opened.account.id, opened.urn, reaction);
      return ok({ urn: opened.urn, situacao: reaction ? "reação feita" : "reação retirada" });
    });
  const hash = await approvalHash(opened.account.id, action);
  return { draftId: `like:${opened.urn}:${comentario ?? ""}`, message, hash, run };
}

function registerLike(server: McpServer, { context, props, opts }: Deps) {
  server.registerTool(
    "curtir",
    {
      title: "Curtir ou reagir",
      description: "Reage a um post ou a um comentário (ou retira a reação), depois da aprovação.",
      inputSchema: z.object({
        post: POST,
        pagina: ON_PAGE,
        comentario: COMMENT_ID.optional(),
        reacao: z.enum(REACTIONS).optional(),
        desfazer: z.boolean().optional(),
        ...CHAT_FIELD,
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async ({ aprovacao_no_chat: chat, ...input }, ctx) =>
      guard(async () => {
        const approval = await likeProposal(context, input);
        return confirm({ context, props, opts, ctx, chat, choice: LIKE, ...approval });
      }),
  );
}

async function deleteProposal(context: Context, post: string, commentId: string, page?: string) {
  const opened = await openPost(context, post, page, "escrever");
  const target = await findComment(opened, commentId);
  const who = quoted(target.from?.name ?? "alguém", 80);
  const action = `APAGAR o comentário de ${who} no post ${opened.urn}. Não dá para desfazer`;
  const text = quoted(target.message, 1250) || "(sem texto)";
  const api = await zernioPublishing(context);
  const message = () => formatApprovalMessage({ action, account: opened.account.name, text, warnings: [] });
  const run = () =>
    limited(context, "apagar_comentario", async () => {
      await api.deleteComment(commentId);
      return ok({ urn: opened.urn, situacao: "comentário apagado" });
    });
  const hash = await approvalHash(opened.account.id, text, "", ["apagar_comentario", opened.urn, commentId]);
  return { draftId: `delete-comment:${commentId}`, message, hash, run };
}

function registerDeleteComment(server: McpServer, { context, props, opts }: Deps) {
  server.registerTool(
    "apagar_comentario",
    {
      title: "Apagar um comentário",
      description: "Apaga um comentário, depois da aprovação. Não dá para desfazer.",
      inputSchema: z.object({ post: POST, pagina: ON_PAGE, comentario: COMMENT_ID, ...CHAT_FIELD }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    async ({ post, pagina, comentario, aprovacao_no_chat: chat }, ctx) =>
      guard(async () => {
        const approval = await deleteProposal(context, post, comentario, pagina);
        return confirm({ context, props, opts, ctx, chat, choice: DELETE, ...approval });
      }),
  );
}

export function registerEngagement(server: McpServer, context: Context, props: Props, opts: PublishingOptions) {
  registerLike(server, { context, props, opts });
  registerDeleteComment(server, { context, props, opts });
}
