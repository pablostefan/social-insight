/** Alterar e cancelar um post que já está na fila do Zernio. */
import { type Draft, formatApprovalMessage, MAX_PUBLISH_PER_DAY, SENT_TTL_MS, utcDayKey } from "../domain/drafts";
import { checkOptions } from "../domain/options";
import { CHANGE_LOCK_MS, parseSchedule } from "../domain/schedule";
import { ZernioError } from "../zernio/api";
import { ZernioRejected } from "../zernio/publishing";
import { loadMedia } from "./draft-media";
import { checkWithZernio, type DraftInput, documentTitle, writtenContent } from "./draft-prepare";
import { draftStatus } from "./draft-send";
import { assertCan, type Context, fail, zernioPublishing } from "./shared";

export async function scheduledDraft(context: Context, id: string): Promise<Draft> {
  await assertCan(context, "publicacao");
  const draft = await context.connections.getDraft(id);
  if (draft?.status !== "agendado" || !draft.postId || draft.scheduledFor === undefined)
    throw new RangeError("Não há post agendado com este identificador. Veja listar_agendados.");
  if (draft.scheduledFor - Date.now() < CHANGE_LOCK_MS)
    throw new RangeError("Falta menos de 2 minutos ou já passou: o post pode estar saindo. Consulte o estado.");
  return draft;
}

export type Change = Partial<DraftInput>;

async function newText(context: Context, draft: Draft, change: Change) {
  if (change.texto === undefined && change.primeiro_comentario === undefined) return {};
  const api = await zernioPublishing(context);
  // o que não mudou já está resolvido (marcações inclusive): não passa de novo pela conferência
  const content = await writtenContent(api, draft.accountId, change.texto ?? "-", change.primeiro_comentario);
  return {
    ...(change.texto !== undefined && { text: content.text, preview: content.preview }),
    // texto novo: a ficha conferida era do antigo
    ...(change.texto !== undefined && draft.traits && { traits: { ...draft.traits, confirmada: false } }),
    ...(change.primeiro_comentario !== undefined && {
      firstComment: content.firstComment,
      commentPreview: content.commentPreview,
    }),
    warnings: content.warnings,
  };
}

async function newMedia(context: Context, draft: Draft, change: Change) {
  if (!change.midia && change.titulo_documento === undefined) return {};
  const media = change.midia ? await loadMedia(context, await zernioPublishing(context), change.midia) : draft.media;
  return { media, documentTitle: documentTitle(media, change.titulo_documento ?? draft.documentTitle) };
}

async function newTime(context: Context, change: Change) {
  if (change.agendar_para === undefined) return {};
  const { fuso: timeZone } = await context.connections.getPreferences();
  return { scheduledFor: parseSchedule(change.agendar_para, Date.now(), timeZone), timeZone };
}

/** O rascunho como ficaria, já conferido no Zernio. Nada é alterado aqui. */
export async function proposeChange(context: Context, draft: Draft, change: Change): Promise<Draft> {
  if (Object.values(change).every((value) => value === undefined)) throw new RangeError("Diga o que mudar.");
  const next: Draft = {
    ...draft,
    warnings: [],
    ...(await newText(context, draft, change)),
    ...(await newMedia(context, draft, change)),
    ...(await newTime(context, change)),
  };
  checkOptions(next);
  next.warnings.push(...(next.media ?? []).flatMap((m) => m.warnings ?? []));
  next.expiresAt = (next.scheduledFor ?? Date.now()) + SENT_TTL_MS;
  // arquivos que não mudam já foram conferidos, e o endereço do envio pode ter expirado
  const check = change.midia ? next : { ...next, media: undefined };
  next.warnings.push(...(await checkWithZernio(await zernioPublishing(context), check)));
  return next;
}

export const cancelMessage = (draft: Draft) =>
  formatApprovalMessage({
    action: "CANCELAR o agendamento deste post",
    account: draft.accountName,
    text: draft.preview,
    comment: draft.commentPreview,
    warnings: [],
    scheduledFor: draft.scheduledFor,
    timeZone: draft.timeZone,
    media: draft.media,
    options: draft,
  });

/** Só uma mudança por vez em cada agendado: cancelar duas vezes devolveria a vaga de outro post. */
async function exclusively<T>(context: Context, id: string, run: (draft: Draft) => Promise<T>) {
  const claimed = await context.connections.claimChange(id);
  if (!claimed) return fail("Já há uma alteração ou um cancelamento em andamento neste post. Confira o estado.");
  try {
    return await run(claimed);
  } finally {
    await context.connections.updateDraft(id, { changingAt: undefined });
  }
}

/** Sem resposta, não se sabe qual horário vale: fica o mais tarde e as duas vagas continuam reservadas. */
async function keepBoth(context: Context, current: Draft, next: Draft, publishDay: string) {
  const scheduledFor = Math.max(current.scheduledFor ?? 0, next.scheduledFor ?? 0);
  const lastError = "Não sei se a alteração foi aplicada: repita a alteração ou cancele o agendamento.";
  const patch = { scheduledFor, expiresAt: scheduledFor + SENT_TTL_MS, publishDay, lastError };
  await context.connections.updateDraft(current.id, patch);
  return lastError;
}

/** Mudar de dia troca a vaga do limite diário: reserva a nova antes de soltar a antiga. */
async function patchPost(context: Context, current: Draft, next: Draft, replaceMedia: boolean) {
  const day = utcDayKey(next.scheduledFor ?? Date.now());
  const moved = day !== current.publishDay;
  if (moved && !(await context.connections.reservePublish(day)))
    return fail(`Limite diário de ${MAX_PUBLISH_PER_DAY} publicações atingido em ${day}.`);
  try {
    await (await zernioPublishing(context)).updatePost(current.postId ?? "", next, replaceMedia);
  } catch (error) {
    if (!(error instanceof ZernioError)) throw error;
    if (!(error instanceof ZernioRejected))
      return fail(`${error.message} ${await keepBoth(context, current, next, day)}`);
    if (moved) await context.connections.releasePublish(day);
    return fail(`O Zernio recusou e nada mudou. ${error.message}`);
  }
  if (moved && current.publishDay) await context.connections.releasePublish(current.publishDay);
  // o estado não vem do rascunho proposto: uma consulta no meio pode tê-lo mudado
  const { status: _status, changingAt: _changingAt, ...content } = next;
  const patch = { ...content, publishDay: day, lastError: undefined };
  return draftStatus((await context.connections.updateDraft(current.id, patch)) ?? next);
}

async function deletePost(context: Context, draft: Draft) {
  try {
    await (await zernioPublishing(context)).deletePost(draft.postId ?? "");
  } catch (error) {
    if (!(error instanceof ZernioError)) throw error;
    const hint = "Consulte estado_da_publicacao e, se continuar agendado, cancele de novo.";
    // 404: um cancelamento anterior já apagou
    if (!error.message.includes("404")) return fail(`${error.message} ${hint}`);
  }
  if (draft.publishDay) await context.connections.releasePublish(draft.publishDay);
  const next = await context.connections.updateDraft(draft.id, { status: "cancelado", lastError: undefined });
  return draftStatus(next ?? draft);
}

export const applyChange = (context: Context, id: string, next: Draft, replaceMedia: boolean) =>
  exclusively(context, id, (current) => patchPost(context, current, next, replaceMedia));

export const cancelPost = (context: Context, id: string) =>
  exclusively(context, id, (current) => deletePost(context, current));
