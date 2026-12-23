/** Regras puras para rascunhos e aprovação por formulário. Sem rede nem MCP. */

export const MAX_POST_LENGTH = 3000;
/** Limite de um comentário no LinkedIn. */
export const MAX_COMMENT_LENGTH = 1250;
export const MAX_ELICIT_MESSAGE_LENGTH = 4000;
export const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_PUBLISH_PER_DAY = 3;
export const ELICIT_TTL_SECONDS = 300;
/** O Zernio guarda a chave de idempotência por 24 h; paramos antes para não duplicar. */
export const RESEND_WINDOW_MS = 23 * 60 * 60 * 1000;
/** Um envio "em andamento" há mais que isto foi interrompido. */
const STALE_SEND_MS = 2 * 60 * 1000;

export type DraftStatus = "pendente" | "enviando" | "publicado" | "incerto" | "falhou";

export type Draft = {
  id: string;
  /** Exatamente o que vai para o Zernio. */
  text: string;
  firstComment?: string;
  /** O que a pessoa lê: marcações pelo nome. */
  preview: string;
  commentPreview?: string;
  warnings: string[];
  accountId: string;
  accountName: string;
  idempotencyKey: string;
  status: DraftStatus;
  createdAt: number;
  expiresAt: number;
  /** O Zernio já conferiu o conteúdo. */
  validated: boolean;
  /** Primeiro e último envio com a chave atual. */
  sentAt?: number;
  attemptAt?: number;
  postId?: string;
  postUrn?: string;
  postUrl?: string;
  lastError?: string;
};

/** Controles e marcas de direção fariam o formulário mostrar algo diferente do que será publicado. */
const UNSAFE = /[\p{Bidi_Control}\u2028\u2029]|(?![\n\t])\p{Cc}/u;

function checkLength(text: string, max: number, what: string): string {
  const clean = text.replace(/\r\n?/g, "\n").trim();
  if (UNSAFE.test(clean)) throw new RangeError(`${what} tem caracteres de controle invisíveis. Apague-os.`);
  if (clean.length === 0) throw new RangeError(`${what} não pode ficar vazio.`);
  if (clean.length > max)
    throw new RangeError(`${what} excede o limite de ${max} caracteres do LinkedIn (${clean.length}).`);
  return clean;
}

export const validateDraftText = (text: string) => checkLength(text, MAX_POST_LENGTH, "O texto do post");
export const validateComment = (text: string) => checkLength(text, MAX_COMMENT_LENGTH, "O primeiro comentário");

type Approval = { account: string; text: string; comment?: string; warnings: string[] };

/** O formulário do Claude mostra um parágrafo só; trocamos quebras de linha por ⏎ e recusamos se não couber. */
export function formatApprovalMessage({ account, text, comment, warnings }: Approval): string {
  const line = (value: string) => value.replace(/\r?\n/g, " ⏎ ");
  const parts = [`Conta: ${account}`, `Texto: ${line(text)}`];
  if (comment) parts.push(`Primeiro comentário: ${line(comment)}`);
  if (warnings.length) parts.push(`ATENÇÃO: ${warnings.join(" ")}`);
  const message = parts.join(" | ");
  if (message.length > MAX_ELICIT_MESSAGE_LENGTH) {
    throw new RangeError(
      `A prévia do post (${message.length} caracteres) excede o limite de ${MAX_ELICIT_MESSAGE_LENGTH} do formulário.`,
    );
  }
  return message;
}

export async function approvalHash(accountId: string, text: string, comment = ""): Promise<string> {
  const source = new TextEncoder().encode(JSON.stringify([accountId, text, comment]));
  const digest = await crypto.subtle.digest("SHA-256", source);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const isDraftExpired = (draft: Pick<Draft, "expiresAt">, now: number): boolean => draft.expiresAt <= now;

export const utcDayKey = (now: number): string => new Date(now).toISOString().slice(0, 10);

/**
 * Pode enviar? Um envio sem resposta certa só se repete com a mesma chave, dentro da janela dela:
 * o Zernio devolve a primeira resposta em vez de publicar de novo.
 */
export function canSend(draft: Draft, now: number): boolean {
  if (draft.status === "pendente") return true;
  if (draft.postId || draft.sentAt === undefined || now - draft.sentAt >= RESEND_WINDOW_MS) return false;
  if (draft.status === "incerto") return true;
  return draft.status === "enviando" && now - (draft.attemptAt ?? now) > STALE_SEND_MS;
}
