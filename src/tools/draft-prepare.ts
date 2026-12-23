/** Monta o rascunho: resolve marcações, confere no Zernio e só então grava. */
import { DRAFT_TTL_MS, type Draft, formatApprovalMessage, validateComment, validateDraftText } from "../domain/drafts";
import { applyMentions, findMentions, type ResolvedMention, reservedCharacters } from "../domain/mentions";
import { ZernioError } from "../zernio/api";
import type { ZernioPublishing } from "../zernio/publishing";
import { type Context, zernioPublishing } from "./shared";

export type DraftInput = { texto: string; primeiro_comentario?: string };

async function resolveMention(api: ZernioPublishing, accountId: string, token: string, url: string) {
  const found = await api.lookupProfile(accountId, url);
  if (found.warning) throw new ZernioError(`Marcação recusada, o nome não veio do LinkedIn: ${found.warning}`);
  if (!found.displayName || !found.mentionFormat?.includes("urn:li:"))
    throw new ZernioError(`Sem identificador para ${url}: tire o @[...] e escreva só o nome, como texto comum.`);
  return { token, url, name: found.displayName, format: found.mentionFormat };
}

async function resolveAll(api: ZernioPublishing, accountId: string, texts: string[]) {
  const resolved = new Map<string, ResolvedMention>();
  for (const { token, url } of texts.flatMap(findMentions))
    if (!resolved.has(token)) resolved.set(token, await resolveMention(api, accountId, token, url));
  return [...resolved.values()];
}

function warningsFor(texts: string[]): string[] {
  const reserved = reservedCharacters(texts.join("\n"));
  if (!reserved.length) return [];
  return [`Caracteres ainda não testados no LinkedIn (podem sair errados): ${reserved.join(" ")}`];
}

/** Lança `ZernioError` se o Zernio apontar erro; devolve os avisos dele. */
export async function checkWithZernio(api: ZernioPublishing, draft: Draft): Promise<string[]> {
  const { valid, issues = [] } = await api.validatePost(draft);
  const describe = (severity: string) =>
    issues.filter((i) => i.severity === severity).map((i) => i.message ?? i.code ?? "sem detalhe");
  if (!valid) throw new ZernioError(`O Zernio recusou o conteúdo: ${describe("error").join("; ")}`);
  return describe("warning");
}

async function buildDraft(context: Context, input: DraftInput): Promise<{ draft: Draft; api: ZernioPublishing }> {
  const text = validateDraftText(input.texto);
  const comment = input.primeiro_comentario ? validateComment(input.primeiro_comentario) : undefined;
  const texts = comment ? [text, comment] : [text];
  texts.forEach(findMentions);
  const api = await zernioPublishing(context);
  const account = await api.linkedInAccount();
  const mentions = await resolveAll(api, account.id, texts);
  const main = applyMentions(text, mentions);
  const extra = comment ? applyMentions(comment, mentions) : undefined;
  const now = Date.now();
  const draft: Draft = {
    id: crypto.randomUUID(),
    text: validateDraftText(main.content),
    firstComment: extra?.content,
    preview: main.preview,
    commentPreview: extra?.preview,
    warnings: warningsFor(texts),
    accountId: account.id,
    accountName: account.name,
    idempotencyKey: crypto.randomUUID(),
    status: "pendente",
    validated: false,
    createdAt: now,
    expiresAt: now + DRAFT_TTL_MS,
  };
  return { draft, api };
}

export const approvalMessage = (draft: Draft) =>
  formatApprovalMessage({
    account: draft.accountName,
    text: draft.preview,
    comment: draft.commentPreview,
    warnings: draft.warnings,
  });

/** Sem publicação ativada não há permissão para validar: o rascunho é conferido antes do formulário. */
export async function prepareDraft(context: Context, input: DraftInput): Promise<Draft> {
  const { draft, api } = await buildDraft(context, input);
  if (await context.connections.publishingEnabled()) {
    draft.warnings.push(...(await checkWithZernio(api, draft)));
    draft.validated = true;
  }
  approvalMessage(draft);
  await context.connections.saveDraft(draft);
  return draft;
}
