/** O formulário de aprovação (elicitation), igual para publicar, agendar, alterar e cancelar. */
import {
  acceptedContent,
  type CallToolResult,
  type InputRequiredResult,
  inputRequired,
  inputResponse,
  type RequestStateCodec,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Props } from "../env";
import { ASK, autoCancelled, chatApprovalEnabled, chatDisabled, confirmInChat } from "./chat-approval";
import { type Context, fail, ok } from "./shared";

export type ElicitationState = { id: string; userId: string; hash: string; draftId?: string; issuedAt?: number };
export type PublishingOptions = {
  era: "legacy" | "modern";
  codec: RequestStateCodec<ElicitationState>;
};

export type ToolReq = {
  mcpReq: {
    envelope?: Record<string, unknown>;
    inputResponses?: Record<string, unknown>;
    requestState: <T = unknown>() => T | undefined;
  };
};

export const choice = (yes: string, no: string, question: string) => ({
  yes,
  schema: z.object({ decisao: z.enum([yes, no]).describe(question) }),
});

export function canElicit(ctx: ToolReq, era: "legacy" | "modern"): boolean {
  if (era !== "modern") return false;
  const caps = ctx.mcpReq.envelope?.["io.modelcontextprotocol/clientCapabilities"] as
    | { elicitation?: unknown }
    | undefined;
  return Boolean(caps?.elicitation);
}

export const answered = (ctx: ToolReq) => inputResponse(ctx.mcpReq.inputResponses, "aprovacao").kind !== "missing";

export async function askApproval(
  codec: RequestStateCodec<ElicitationState>,
  message: string,
  state: ElicitationState,
  schema: ReturnType<typeof choice>["schema"],
) {
  return inputRequired({
    inputRequests: { aprovacao: inputRequired.elicit({ message, requestedSchema: schema }) },
    requestState: await codec.mint(state),
  });
}

type Approval = {
  context: Context;
  props: Props;
  opts: PublishingOptions;
  ctx: unknown;
  draftId: string;
  hash: string;
  choice: ReturnType<typeof choice>;
  message: () => string;
  run: () => Promise<CallToolResult>;
  /** Presente: a aprovação vem escrita no chat, sem formulário. */
  chat?: string;
  /** Ação sem código, para pedidos que o dono faz direto na conversa (cancelar agendamento). */
  direct?: () => Promise<CallToolResult>;
};

/**
 * O pedido pelo chat (`"pedir"` ou `direct`) só passa sem formulário quando o programa não o declara
 * ou o cancela sozinho; um programa que o mostra precisa usá-lo.
 */
export async function confirm(approval: Approval): Promise<CallToolResult | InputRequiredResult> {
  const { context, chat, direct, opts } = approval;
  const byChat = () => confirmInChat({ ...approval, answer: chat ?? "" });
  if (chat !== undefined && chat !== ASK) return approvedBy("chat", await byChat());
  const skip = direct ? async () => approvedBy("chat", await direct()) : chat === ASK ? byChat : undefined;
  if (skip) {
    if (!chatApprovalEnabled(context)) return chatDisabled();
    if (!canElicit(approval.ctx as ToolReq, opts.era)) return skip();
  }
  return confirmByForm(approval, skip);
}

/** Diz por onde veio o sim: no chat o servidor confia no assistente, no formulário não. */
const approvedBy = (caminho: "formulario" | "chat", result: CallToolResult) =>
  result.isError || !result.structuredContent ? result : ok({ ...result.structuredContent, aprovadoPor: caminho });

async function showForm({ props, opts, ctx, draftId, hash, choice, message }: Approval) {
  if (!canElicit(ctx as ToolReq, opts.era))
    return fail("Este programa não suporta formulário de aprovação (elicitation). Ação bloqueada.");
  const state = { id: crypto.randomUUID(), userId: props.userId, draftId, hash, issuedAt: Date.now() };
  return askApproval(opts.codec, message(), state, choice.schema);
}

/** O formulário se cancelou sozinho e ninguém pediu o chat: só diz o caminho, nada é aprovado. */
const notShown = () =>
  ok({
    publicado: false,
    acao: "cancel",
    motivo: "o formulário parece não ter aparecido para o dono; nada foi feito",
    proximoPasso:
      'Não use o site no lugar. Chame de novo com aprovacao_no_chat: "pedir" e siga o que vier: prévia, botão e ' +
      "o sim do dono. Em cancelar_agendamento, use sem_formulario: true, só se o dono pediu o cancelamento.",
  });

function refused(context: Context, action: string, askedByChat: boolean, auto: boolean) {
  if (auto && !askedByChat && chatApprovalEnabled(context)) return notShown();
  return ok({
    publicado: false,
    acao: action,
    motivo: "não aprovado no formulário",
    ...(askedByChat && {
      proximoPasso:
        "Este programa mostrou o formulário, então o chat não vale aqui. Chame sem aprovacao_no_chat " +
        "(e sem sem_formulario) e peça ao dono para responder no formulário.",
    }),
  });
}

/** Primeira chamada: mostra o formulário. Segunda: confere a resposta, usa a aprovação uma vez e age. */
async function confirmByForm(approval: Approval, skip?: () => Promise<CallToolResult>) {
  const { context, props, draftId, hash } = approval;
  const ctx = approval.ctx as ToolReq;
  const view = inputResponse(ctx.mcpReq.inputResponses, "aprovacao");
  if (view.kind === "missing") return showForm(approval);
  const state = ctx.mcpReq.requestState<ElicitationState>();
  if (!state || state.userId !== props.userId || state.draftId !== draftId || state.hash !== hash)
    return fail("Aprovação inválida ou não corresponde a este pedido.");
  const action = view.kind === "elicit" ? view.action : view.kind;
  const alone = action === "cancel" && autoCancelled(context, Date.now() - (state.issuedAt ?? 0));
  const auto = skip && alone;
  const accepted = acceptedContent(ctx.mcpReq.inputResponses, "aprovacao", approval.choice.schema);
  if (!auto && (action !== "accept" || accepted?.decisao !== approval.choice.yes))
    return refused(context, action, !!skip, alone);
  if (!(await context.connections.consumeApproval(state.id)))
    return fail("Aprovação já utilizada. Inicie uma nova confirmação.");
  return auto ? skip() : approvedBy("formulario", await approval.run());
}
