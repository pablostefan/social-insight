/** Ferramentas dos agendados: listar, alterar e cancelar (cada mudança com formulário). */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { draftHash, MAX_POST_LENGTH } from "../domain/drafts";
import { formatSchedule } from "../domain/schedule";
import type { Props } from "../env";
import { choice, confirm, type PublishingOptions } from "./approval";
import { chatApprovalEnabled, chatDisabled } from "./chat-approval";
import { applyChange, cancelMessage, cancelPost, proposeChange, scheduledDraft } from "./draft-change";
import { assertSameFiles } from "./draft-media";
import { approvalMessage } from "./draft-prepare";
import { CHAT_FIELD, DRAFT_FIELDS } from "./publishing";
import { type Context, guard, ok } from "./shared";

const CHANGE = choice("Alterar", "Não alterar", "Aplicar esta alteração?");
const CANCEL = choice("Cancelar agendamento", "Manter agendado", "Cancelar este agendamento?");

const DRAFT_ID = z.string().min(1).max(100);

function registerListar(server: McpServer, context: Context) {
  server.registerTool(
    "listar_agendados",
    {
      title: "Posts agendados",
      description:
        "Lista os posts agendados e os que falharam, deste servidor. Não mostra os criados direto no Zernio.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () =>
      guard(async () => {
        const drafts = (await context.connections.listDrafts()).filter((d) => d.status === "agendado");
        drafts.sort((a, b) => (a.scheduledFor ?? 0) - (b.scheduledFor ?? 0));
        const falharam = (await context.connections.listDrafts())
          .filter((d) => d.status === "falhou")
          .map((d) => ({ rascunho: d.id, texto: d.preview, erro: d.lastError ?? null }));
        return ok({
          falharam,
          agendados: drafts.map((d) => ({
            rascunho: d.id,
            quando: formatSchedule(d.scheduledFor ?? 0),
            texto: d.preview,
            ...((d.scheduledFor ?? 0) <= Date.now() && {
              situacao: "A hora já passou: confira com estado_da_publicacao.",
            }),
            arquivos: (d.media ?? []).map((m) => m.name),
          })),
        });
      }),
  );
}

function registerAlterar(server: McpServer, context: Context, props: Props, opts: PublishingOptions) {
  server.registerTool(
    "alterar_agendamento",
    {
      title: "Alterar post agendado",
      description:
        "Muda texto, comentário, arquivos ou horário (de Brasília) de um post agendado, com formulário de aprovação.",
      inputSchema: z.object({
        rascunho: DRAFT_ID,
        texto: z.string().max(MAX_POST_LENGTH).optional(),
        ...DRAFT_FIELDS,
        ...CHAT_FIELD,
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    async ({ rascunho, aprovacao_no_chat: chat, ...change }, ctx) =>
      guard(async () => {
        const current = await scheduledDraft(context, rascunho);
        const next = await proposeChange(context, current, change);
        return confirm({
          context,
          props,
          opts,
          ctx,
          chat,
          draftId: current.id,
          hash: await draftHash(next, "alterar"),
          choice: CHANGE,
          message: () => approvalMessage(next, "ALTERAR o post agendado; vai ficar assim"),
          run: async () => {
            const replaceMedia = change.midia !== undefined;
            if (replaceMedia) await assertSameFiles(next.media);
            // a resposta demora: confere de novo se o post ainda pode mudar
            await scheduledDraft(context, rascunho);
            return applyChange(context, rascunho, next, replaceMedia);
          },
        });
      }),
  );
}

function registerCancelar(server: McpServer, context: Context, props: Props, opts: PublishingOptions) {
  server.registerTool(
    "cancelar_agendamento",
    {
      title: "Cancelar post agendado",
      description: "Tira um post da fila antes de sair, com formulário de aprovação.",
      inputSchema: z.object({
        rascunho: DRAFT_ID,
        sem_formulario: z
          .boolean()
          .optional()
          .describe("Cancela sem formulário, só a pedido do dono e se o servidor permitir a aprovação pelo chat."),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    async ({ rascunho, sem_formulario }, ctx) =>
      guard(async () => {
        const current = await scheduledDraft(context, rascunho);
        // só tira da fila: com a aprovação pelo chat ligada, o pedido do dono na conversa basta
        if (sem_formulario) return chatApprovalEnabled(context) ? cancelPost(context, rascunho) : chatDisabled();
        return confirm({
          context,
          props,
          opts,
          ctx,
          draftId: current.id,
          hash: await draftHash(current, "cancelar"),
          choice: CANCEL,
          message: () => cancelMessage(current),
          run: async () => {
            await scheduledDraft(context, rascunho);
            return cancelPost(context, rascunho);
          },
        });
      }),
  );
}

export function registerSchedule(server: McpServer, context: Context, props: Props, opts: PublishingOptions) {
  registerListar(server, context);
  registerAlterar(server, context, props, opts);
  registerCancelar(server, context, props, opts);
}
