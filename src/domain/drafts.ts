/** Regras puras para rascunhos e aprovação por formulário. Sem rede nem MCP. */
import type { Media, MediaKind } from "./media";
import { describeOptions, type PostOptions } from "./options";
import { formatSchedule } from "./schedule";
import { checkLength, quoted } from "./text";
import type { Traits } from "./traits";

export const MAX_POST_LENGTH = 3000;
/** Limite de um comentário no LinkedIn. */
export const MAX_COMMENT_LENGTH = 1250;
export const MAX_ELICIT_MESSAGE_LENGTH = 4000;
export const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Depois de enviado, espera a revisão da semana anotar o resultado. */
export const SENT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_PUBLISH_PER_DAY = 3;
export const ELICIT_TTL_SECONDS = 300;
/** O Zernio guarda a chave de idempotência por 24 h; paramos antes para não duplicar. */
export const RESEND_WINDOW_MS = 23 * 60 * 60 * 1000;
/** Um envio "em andamento" há mais que isto foi interrompido. */
const STALE_SEND_MS = 2 * 60 * 1000;

export type DraftStatus = "pendente" | "enviando" | "agendado" | "publicado" | "cancelado" | "incerto" | "falhou";

export type Draft = PostOptions & {
  id: string;
  /** Exatamente o que vai para o Zernio. */
  text: string;
  firstComment?: string;
  /** O que a pessoa lê: marcações pelo nome. */
  preview: string;
  commentPreview?: string;
  warnings: string[];
  media?: Media[];
  /** Título que o LinkedIn mostra num PDF. */
  documentTitle?: string;
  /** Instante do agendamento; sem ele, publica na hora. */
  scheduledFor?: number;
  /** Fuso em que o horário foi pedido e é mostrado. */
  timeZone?: string;
  /** Dia (UTC) em que a vaga do limite diário foi reservada. */
  publishDay?: string;
  /** Uma alteração ou cancelamento em andamento; impede duas ao mesmo tempo. */
  changingAt?: number;
  accountId: string;
  accountName: string;
  /** Page em que o post sai; sem ela, no perfil pessoal. */
  organizationUrn?: string;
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
  /** Ficha do post; passa para o post salvo quando ele sai. Não faz parte da aprovação. */
  traits?: Traits;
};

export const validateDraftText = (text: string) => checkLength(text, MAX_POST_LENGTH, "O texto do post");
export const validateComment = (text: string) => checkLength(text, MAX_COMMENT_LENGTH, "O primeiro comentário");

const KIND_NAME: Record<MediaKind, string> = { image: "imagem", video: "vídeo", document: "documento" };

type Approval = {
  account: string;
  text: string;
  comment?: string;
  warnings: string[];
  action?: string;
  scheduledFor?: number;
  timeZone?: string;
  media?: Media[];
  documentTitle?: string;
  options?: PostOptions;
};

function describeMedia(media: Media[], links: boolean): string {
  const items = media.map((m, i) => {
    const size = m.size < 1024 * 1024 ? `${Math.ceil(m.size / 1024)} KB` : `${(m.size / 1024 / 1024).toFixed(1)} MB`;
    const alt = m.altText ? `, descrição: ${quoted(m.altText, 1000)}` : "";
    const link = links ? ` ${m.url}` : "";
    const cover = m.cover ? `, capa: ${quoted(m.cover.name, 200)}${links ? ` ${m.cover.url}` : ""}` : "";
    return `${i + 1}) ${quoted(m.name, 200)} (${KIND_NAME[m.kind]}, ${size}, sha ${m.sha256.slice(0, 8)}${alt}${cover})${link}`;
  });
  return `Arquivos: ${items.join("; ")}`;
}

/** O formulário do Claude mostra um parágrafo só; trocamos quebras de linha por ⏎ e recusamos se não couber. */
export function formatApprovalMessage(approval: Approval): string {
  const { account, text, comment, warnings, action, scheduledFor, media, documentTitle, options } = approval;
  const { timeZone } = approval;
  const line = (value: string) => value.replace(/\r?\n/g, " ⏎ ");
  const build = (links: boolean) => {
    const parts = action ? [action] : [];
    parts.push(`Conta: ${account.replaceAll("|", "¦")}`);
    if (scheduledFor !== undefined) parts.push(`Quando: ${formatSchedule(scheduledFor, timeZone)}`);
    parts.push(`Texto: ${line(text)}`);
    if (comment) parts.push(`Primeiro comentário: ${line(comment)}`);
    if (documentTitle) parts.push(`Título do documento: ${quoted(documentTitle, 400)}`);
    if (options) parts.push(...describeOptions(options));
    if (media?.length) parts.push(describeMedia(media, links));
    if (warnings.length) parts.push(`ATENÇÃO: ${warnings.join(" ")}`);
    return parts.join(" | ");
  };
  // os links ajudam a conferir o arquivo, mas saem se o conjunto não couber
  const full = build(true);
  const message = full.length > MAX_ELICIT_MESSAGE_LENGTH ? build(false) : full;
  if (message.length > MAX_ELICIT_MESSAGE_LENGTH) {
    throw new RangeError(
      `A prévia do post (${message.length} caracteres) excede o limite de ${MAX_ELICIT_MESSAGE_LENGTH} do formulário.`,
    );
  }
  return message;
}

/** Tudo o que a pessoa aprova entra na conta: mudar qualquer parte invalida a aprovação. */
export async function approvalHash(
  accountId: string,
  text: string,
  comment = "",
  extra: unknown[] = [],
): Promise<string> {
  const source = new TextEncoder().encode(JSON.stringify([accountId, text, comment, ...extra]));
  const digest = await crypto.subtle.digest("SHA-256", source);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const draftHash = (draft: Draft, action: string) =>
  approvalHash(draft.accountId, draft.text, draft.firstComment, [
    action,
    draft.postId ?? null,
    draft.scheduledFor ?? null,
    draft.documentTitle ?? null,
    draft.organizationUrn ?? null,
    (draft.media ?? []).map((m) => [m.id, m.sha256, m.altText ?? null, m.cover?.sha256 ?? null]),
    [draft.reshareUrl ?? null, draft.disableLinkPreview ?? false, draft.poll ?? null],
    [draft.audience ?? null, draft.geoRestriction ?? null, draft.destinations ?? null],
  ]);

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

/** Mudanças no que já está no ar, por dia (UTC): freio para um assistente enganado. */
export const DAILY_LIMITS = {
  editar: 5,
  apagar: 3,
  comentar: 10,
  importar_arquivo: 10,
  curtir: 20,
  apagar_comentario: 5,
  resposta_automatica: 3,
} as const;
export type LimitedAction = keyof typeof DAILY_LIMITS;
