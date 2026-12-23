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
import { confirmInChat } from "./chat-approval";
import { type Context, fail, ok } from "./shared";

export type ElicitationState = { id: string; userId: string; hash: string; draftId?: string };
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
};

/** Primeira chamada: mostra o formulário. Segunda: confere a resposta, usa a aprovação uma vez e age. */
export async function confirm(approval: Approval): Promise<CallToolResult | InputRequiredResult> {
  const { context, props, opts, draftId, hash } = approval;
  if (approval.chat !== undefined) return confirmInChat({ ...approval, answer: approval.chat });
  const ctx = approval.ctx as ToolReq;
  const view = inputResponse(ctx.mcpReq.inputResponses, "aprovacao");
  if (view.kind === "missing") {
    if (!canElicit(ctx, opts.era))
      return fail("Este programa não suporta formulário de aprovação (elicitation). Ação bloqueada.");
    const state = { id: crypto.randomUUID(), userId: props.userId, draftId, hash };
    return askApproval(opts.codec, approval.message(), state, approval.choice.schema);
  }
  const state = ctx.mcpReq.requestState<ElicitationState>();
  if (!state || state.userId !== props.userId || state.draftId !== draftId || state.hash !== hash)
    return fail("Aprovação inválida ou não corresponde a este pedido.");
  const accepted = acceptedContent(ctx.mcpReq.inputResponses, "aprovacao", approval.choice.schema);
  const action = view.kind === "elicit" ? view.action : view.kind;
  if (action !== "accept" || accepted?.decisao !== approval.choice.yes)
    return ok({ publicado: false, acao: action, motivo: "não aprovado no formulário" });
  if (!(await context.connections.consumeApproval(state.id)))
    return fail("Aprovação já utilizada. Inicie uma nova confirmação.");
  return approval.run();
}
