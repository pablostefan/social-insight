/**
 * Aprovação escrita no chat, para quando o formulário não aparece. Desligada por padrão (APROVACAO_NO_CHAT).
 * O servidor prende o código ao conteúdo da prévia, mas não vê quem o devolve: confia no assistente.
 */
import type { CallToolResult } from "@modelcontextprotocol/server";
import { type Context, fail, ok } from "./shared";

export const CHAT_APPROVAL_TTL_MS = 30 * 60_000;
/** Valor de `aprovacao_no_chat` que pede a prévia e um código novo. */
export const ASK = "pedir";

/**
 * Um formulário cancelado antes disto foi o programa, não a pessoa (há programas que o declaram e não
 * mostram). É uma aproximação: o protocolo responde `cancel` nos dois casos.
 */
export const AUTO_CANCEL_MS = 2000;

export const autoCancelled = (context: Context, elapsedMs: number) =>
  elapsedMs < Number(context.env.APROVACAO_AUTO_CANCELA_MS ?? AUTO_CANCEL_MS);

export const chatApprovalEnabled = (context: Context) => context.env.APROVACAO_NO_CHAT === "sim";

export const chatDisabled = () => fail("Aprovação pelo chat desligada neste servidor. Use o formulário.");

type ChatRequest = {
  context: Context;
  draftId: string;
  hash: string;
  answer: string;
  message: () => string;
  run: () => Promise<CallToolResult>;
};

async function ask({ context, draftId, hash, message }: ChatRequest) {
  const codigo = crypto.randomUUID().slice(0, 8);
  const expiresAt = Date.now() + CHAT_APPROVAL_TTL_MS;
  const previa = message();
  await context.connections.saveChatApproval(draftId, { codigo, hash, expiresAt });
  return ok({
    publicado: false,
    previa,
    codigo,
    validoAte: new Date(expiresAt).toISOString(),
    proximoPasso:
      "Mostre a prévia exata ao dono e pergunte com o botão de pergunta do programa (sem botão, peça o sim escrito). " +
      "Só repita a chamada com aprovacao_no_chat igual ao código depois do sim dele.",
  });
}

export async function confirmInChat(request: ChatRequest): Promise<CallToolResult> {
  const { context, draftId, hash, answer } = request;
  if (!chatApprovalEnabled(context)) return chatDisabled();
  if (answer === ASK) return ask(request);
  if (!(await context.connections.takeChatApproval(draftId, answer, hash)))
    return fail('Código inválido, usado, vencido ou o conteúdo mudou. Peça outra prévia com "pedir".');
  return request.run();
}
