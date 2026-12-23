/** `tentar_de_novo`: reenvia um post que o LinkedIn recusou, com aprovação. */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { type Draft, draftHash, MAX_PUBLISH_PER_DAY, utcDayKey } from "../domain/drafts";
import type { Props } from "../env";
import { ZernioError } from "../zernio/api";
import type { Job } from "../zernio/published";
import { ZernioRejected } from "../zernio/publishing";
import { choice, confirm, type PublishingOptions } from "./approval";
import { approvalMessage } from "./draft-prepare";
import { draftStatus } from "./draft-send";
import { CHAT_FIELD } from "./publishing";
import { type Context, fail, guard, zernioPublishing } from "./shared";

const RETRY = choice("Tentar de novo", "Não tentar", "Enviar este post outra vez?");
const ACTION = "TENTAR DE NOVO um post que falhou (confira no LinkedIn se ele não saiu)";

async function failedDraft(context: Context, id: string): Promise<Draft & { postId: string }> {
  if (!(await context.connections.publishingEnabled()))
    throw new ZernioError(`Publicação desativada. Ative em ${context.env.PUBLIC_URL}/conexoes`);
  const draft = await context.connections.getDraft(id);
  if (draft?.status !== "falhou" || !draft.postId)
    throw new RangeError("Não há post com falha com este identificador. Veja listar_agendados.");
  return { ...draft, postId: draft.postId };
}

async function retry(context: Context, id: string) {
  const draft = await failedDraft(context, id);
  const day = utcDayKey(Date.now());
  if (!(await context.connections.reservePublish(day)))
    return fail(`Limite diário de ${MAX_PUBLISH_PER_DAY} publicações atingido em ${day}.`);
  // marca antes de chamar: uma segunda aprovação não reenvia em paralelo
  const next = await context.connections.claimRetry(id, day);
  if (!next) {
    await context.connections.releasePublish(day);
    return fail("Este post já está sendo reenviado.");
  }
  let job: Job;
  try {
    // espera o Zernio começar: consultado antes, o post ainda mostraria a falha antiga
    const api = await zernioPublishing(context);
    job = await api.settle(await api.retryPost(draft.postId));
  } catch (error) {
    if (!(error instanceof ZernioRejected)) throw error;
    await context.connections.releasePublish(day);
    await context.connections.updateDraft(id, { status: "falhou", lastError: error.message });
    return fail(`O Zernio recusou e nada foi publicado. ${error.message}`);
  }
  if (job.status !== "failed") return draftStatus(next);
  const reason = job.errors?.map((e) => e.message ?? e.code).join("; ") || "sem detalhe";
  await context.connections.updateDraft(id, { status: "falhou", lastError: reason });
  return fail(`O Zernio não concluiu o reenvio: ${reason}. Confira no LinkedIn antes de tentar outra vez.`);
}

export function registerRetry(server: McpServer, context: Context, props: Props, opts: PublishingOptions) {
  server.registerTool(
    "tentar_de_novo",
    {
      title: "Tentar de novo um post que falhou",
      description: "Reenvia agora um post com falha, depois da aprovação. Antes, confira se ele não saiu no LinkedIn.",
      inputSchema: z.object({ rascunho: z.string().min(1).max(100), ...CHAT_FIELD }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async ({ rascunho, aprovacao_no_chat: chat }, ctx) =>
      guard(async () => {
        const draft = await failedDraft(context, rascunho);
        const message = () => approvalMessage({ ...draft, scheduledFor: undefined }, ACTION);
        const hash = await draftHash(draft, "tentar");
        const run = () => retry(context, rascunho);
        return confirm({ context, props, opts, ctx, chat, draftId: draft.id, hash, choice: RETRY, message, run });
      }),
  );
}
