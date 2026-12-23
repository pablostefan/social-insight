/** Envia o rascunho aprovado e acompanha o resultado. */
import { canSend, type Draft, MAX_PUBLISH_PER_DAY, SENT_TTL_MS, utcDayKey } from "../domain/drafts";
import { parsePostUrn, type SavedPost } from "../domain/posts";
import { assertSchedulable, formatSchedule } from "../domain/schedule";
import { formatOf } from "../domain/traits";
import { ZernioError } from "../zernio/api";
import { type PostLeg, type ZernioPublishing, ZernioRejected } from "../zernio/publishing";
import { type Context, fail, ok, zernioPublishing } from "./shared";

export function draftStatus(draft: Draft) {
  return ok({
    rascunho: draft.id,
    status: draft.status,
    publicado: draft.status === "publicado",
    agendadoPara: draft.scheduledFor === undefined ? null : formatSchedule(draft.scheduledFor, draft.timeZone),
    postUrn: draft.postUrn ?? null,
    postUrl: draft.postUrl ?? null,
    erro: draft.lastError ?? null,
  });
}

/** Recusa certa no primeiro envio: o rascunho volta a pendente, com chave nova. */
async function undoSend(context: Context, draft: Draft) {
  await context.connections.updateDraft(draft.id, {
    status: "pendente",
    sentAt: undefined,
    attemptAt: undefined,
    publishDay: undefined,
    idempotencyKey: crypto.randomUUID(),
  });
}

async function markUncertain(context: Context, draft: Draft, reason: string) {
  await context.connections.updateDraft(draft.id, { status: "incerto", lastError: reason });
  return fail(
    `Estado do envio incerto (${reason}). Chame publicar_post de novo com este rascunho: ` +
      "a mesma chave é reenviada e o post não duplica.",
  );
}

type Attempt = { draft: Draft; first: boolean; dayKey: string | null };

async function send(context: Context, api: ZernioPublishing, { draft, first, dayKey }: Attempt) {
  let postId: string;
  try {
    postId = await api.createPost(draft, draft.idempotencyKey);
  } catch (error) {
    if (!(error instanceof ZernioError)) throw error;
    // num reenvio a recusa não prova nada: a primeira tentativa pode ter publicado
    if (!(error instanceof ZernioRejected) || !first) return markUncertain(context, draft, error.message);
    await undoSend(context, draft);
    if (dayKey) await context.connections.releasePublish(dayKey);
    return fail(`O Zernio recusou e nada foi publicado. ${error.message}`);
  }
  const status = draft.scheduledFor === undefined ? "enviando" : "agendado";
  const expiresAt = (draft.scheduledFor ?? Date.now()) + SENT_TTL_MS;
  await context.connections.updateDraft(draft.id, { status, postId, expiresAt, lastError: undefined });
  return ok({
    publicado: false,
    status,
    rascunho: draft.id,
    agendadoPara: draft.scheduledFor === undefined ? null : formatSchedule(draft.scheduledFor, draft.timeZone),
    proximoPasso: "Consulte estado_da_publicacao.",
  });
}

/** Reserva o rascunho e a cota do dia em que o post sai; o reenvio no mesmo dia não gasta outra vaga. */
export async function submitDraft(context: Context, draft: Draft) {
  // a resposta ao formulário demora: o horário precisa continuar no futuro
  if (draft.scheduledFor !== undefined) {
    if (draft.status === "pendente") assertSchedulable(draft.scheduledFor, Date.now());
    // reenvio depois da hora publicaria na hora, se o primeiro pedido não tiver chegado
    else if (draft.scheduledFor <= Date.now())
      return fail("A hora já passou. Confira na fila do Zernio e no LinkedIn antes de preparar outro rascunho.");
  }
  const api = await zernioPublishing(context);
  const claimed = await context.connections.claimDraft(draft.id);
  if (!claimed?.sentAt) return fail("Este rascunho já está sendo enviado ou foi publicado.");
  // decidido pelo rascunho reservado, não pelo lido antes: outra chamada pode ter enviado no meio
  const first = claimed.sentAt === claimed.attemptAt;
  const day = utcDayKey(claimed.scheduledFor ?? Date.now());
  const dayKey = claimed.publishDay === day ? null : day;
  if (dayKey && !(await context.connections.reservePublish(dayKey))) {
    if (first) await undoSend(context, claimed);
    else await context.connections.updateDraft(claimed.id, { status: "incerto" });
    return fail(`Limite diário de ${MAX_PUBLISH_PER_DAY} publicações atingido em ${day}.`);
  }
  if (dayKey) await context.connections.updateDraft(claimed.id, { publishDay: dayKey });
  return send(context, api, { draft: claimed, first, dayKey });
}

/** O que fica do rascunho depois que ele sai: texto, data, hora e ficha. */
function published(draft: Draft, urn: string): SavedPost {
  const time = draft.scheduledFor ?? draft.attemptAt ?? draft.sentAt;
  return {
    urn,
    text: draft.preview,
    origin: "zernio",
    ...(time !== undefined && { publishedTime: time, publishedAt: utcDayKey(time) }),
    traits: { confirmada: false, ...draft.traits, formato: formatOf(draft) },
  };
}

async function finish(context: Context, draft: Draft, leg: PostLeg) {
  const postUrl = leg.platformPostUrl ?? undefined;
  const postUrn = parsePostUrn(leg.platformPostId ?? "") ?? parsePostUrn(postUrl ?? "") ?? undefined;
  const next = await context.connections.updateDraft(draft.id, { status: "publicado", postUrn, postUrl });
  // as métricas são do perfil pessoal: post de Page (ou em vários lugares) não entra na lista
  if (postUrn && !draft.organizationUrn && !draft.destinations) {
    // falha ao memorizar (ex.: limite de posts) não muda o fato de já ter publicado
    await context.connections
      .savePublished(published(draft, postUrn))
      .catch((error) => console.error("savePost após publicação", (error as Error).message));
  }
  return draftStatus(next ?? draft);
}

/** O Zernio manda `{ message, category, source }`; a mensagem pode avisar que o post talvez já saiu. */
function reasonOf({ error }: PostLeg): string | undefined {
  const message = typeof error === "string" ? error : (error as { message?: unknown } | null | undefined)?.message;
  return typeof message === "string" && message ? message.slice(0, 500) : undefined;
}

async function markFailed(context: Context, draft: Draft, leg: PostLeg) {
  const lastError = reasonOf(leg) ?? "O LinkedIn recusou a publicação.";
  const next = await context.connections.updateDraft(draft.id, { status: "falhou", lastError });
  return draftStatus(next ?? draft);
}

/** Sem id do post não há o que consultar: só reenviar com a mesma chave ou olhar o LinkedIn. */
function unsent(draft: Draft) {
  if (draft.status === "pendente" || draft.status === "falhou") return draftStatus(draft);
  const lastError = canSend(draft, Date.now())
    ? "Sem confirmação do envio. Chame publicar_post de novo: a mesma chave não duplica."
    : "Sem confirmação do envio. Confira no LinkedIn antes de preparar outro rascunho.";
  return draftStatus({ ...draft, lastError });
}

const FAILED = ["failed", "cancelled"];
const DONE = ["published", ...FAILED];

/** Em vários destinos só termina quando todos terminam; um que falhou deixa o rascunho como falho. */
async function trackMany(context: Context, draft: Draft, legs: PostLeg[]) {
  const destinos = legs.map((leg) => ({ situacao: leg.status ?? null, link: leg.platformPostUrl ?? null }));
  const failed = legs.filter((leg) => FAILED.includes(leg.status ?? ""));
  let result = draftStatus(draft);
  if (legs.every((leg) => DONE.includes(leg.status ?? ""))) {
    const reasons = [...new Set(failed.map(reasonOf).filter(Boolean))].join("; ");
    const lastError = `Falhou em ${failed.length} de ${legs.length} destinos.${reasons && ` ${reasons}`}`;
    const patch = failed.length ? { status: "falhou" as const, lastError } : { status: "publicado" as const };
    result = draftStatus((await context.connections.updateDraft(draft.id, patch)) ?? draft);
  }
  return ok({ ...result.structuredContent, destinos });
}

export async function trackDraft(context: Context, draft: Draft) {
  if (["publicado", "falhou", "cancelado"].includes(draft.status)) return draftStatus(draft);
  if (!draft.postId) return unsent(draft);
  const legs = await (await zernioPublishing(context)).postLegs(draft.postId, draft.accountId);
  if (draft.destinations) return trackMany(context, draft, legs);
  const [leg] = legs;
  if (leg?.status === "published") return finish(context, draft, leg);
  if (leg && FAILED.includes(leg.status ?? "")) return markFailed(context, draft, leg);
  return draftStatus(draft);
}
