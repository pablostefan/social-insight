/** Monta o rascunho: resolve marcações, confere no Zernio e só então grava. */
import { AUDIENCE_WARNING, type AudienceInput, buildAudience, countryCodes, GEO_WARNING } from "../domain/audience";
import { DRAFT_TTL_MS, type Draft, formatApprovalMessage, validateComment, validateDraftText } from "../domain/drafts";
import { MAX_DOCUMENT_TITLE, type Media } from "../domain/media";
import {
  applyMentions,
  findMentions,
  marksSchoolOrShowcase,
  type ResolvedMention,
  reservedCharacters,
} from "../domain/mentions";
import { buildPoll, checkOptions, checkReshare, type PollInput, type PostOptions } from "../domain/options";
import { parseSchedule } from "../domain/schedule";
import { mergeTraits, type TraitsInput } from "../domain/traits";
import { ZernioError } from "../zernio/api";
import type { ZernioPublishing } from "../zernio/publishing";
import { loadMedia, type MediaInput } from "./draft-media";
import { assertCan, type Context, findPostUrn, zernioPublishing } from "./shared";

export type DraftInput = {
  texto: string;
  primeiro_comentario?: string;
  midia?: MediaInput[];
  titulo_documento?: string;
  agendar_para?: string;
  pagina?: string;
  destinos?: string[];
  publico?: AudienceInput;
  paises_visiveis?: string[];
  repostar?: string;
  sem_previa_de_link?: boolean;
  enquete?: PollInput;
  ficha?: TraitsInput;
};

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

const UNTESTED_PAGE = "Marcação de página de escola ou vitrine ainda não testada: pode ser recusada.";
const UNTESTED_MENTION =
  "Marcação em comentário ou resposta ainda não testada no LinkedIn: pode sair como texto. Confira depois de publicar.";

/** Comentário com marcações: `content` vai para o Zernio, `preview` é o que a pessoa lê. */
export async function markedComment(api: ZernioPublishing, accountId: string, text: string) {
  const mentions = await resolveAll(api, accountId, [text]);
  const marked = applyMentions(text, mentions);
  // o limite vale para o que se lê, com o nome no lugar do link
  validateComment(marked.preview);
  const warnings = warningsFor([text]);
  if (mentions.length) warnings.push(UNTESTED_MENTION);
  return { ...marked, warnings };
}

function warningsFor(texts: string[]): string[] {
  const joined = texts.join("\n");
  const reserved = reservedCharacters(joined);
  const warnings = marksSchoolOrShowcase(joined) ? [UNTESTED_PAGE] : [];
  if (reserved.length)
    warnings.push(`Caracteres ainda não testados no LinkedIn (podem sair errados): ${reserved.join(" ")}`);
  return warnings;
}

/** Lança `ZernioError` se o Zernio apontar erro; devolve os avisos dele. */
export async function checkWithZernio(api: ZernioPublishing, draft: Draft): Promise<string[]> {
  const { valid, issues = [] } = await api.validatePost(draft);
  const describe = (severity: string) =>
    issues.filter((i) => i.severity === severity).map((i) => i.message ?? i.code ?? "sem detalhe");
  if (!valid) throw new ZernioError(`O Zernio recusou o conteúdo: ${describe("error").join("; ")}`);
  return describe("warning");
}

/** Resolve marcações de texto e comentário juntos, para consultar cada perfil uma vez. */
export async function writtenContent(api: ZernioPublishing, accountId: string, texto: string, comentario?: string) {
  const text = validateDraftText(texto);
  const comment = comentario ? validateComment(comentario) : undefined;
  const texts = comment ? [text, comment] : [text];
  texts.forEach(findMentions);
  const mentions = await resolveAll(api, accountId, texts);
  const main = applyMentions(text, mentions);
  const extra = comment ? applyMentions(comment, mentions) : undefined;
  return {
    text: validateDraftText(main.content),
    firstComment: extra?.content,
    preview: main.preview,
    commentPreview: extra?.preview,
    warnings: warningsFor(texts),
  };
}

/** Só documento leva título; sem um, vale o nome do arquivo. */
export function documentTitle(media: Media[] = [], title?: string): string | undefined {
  const document = media.find((m) => m.kind === "document");
  if (!document) return undefined;
  const clean = (title ?? document.name.replace(/\.(pdf|pptx?|docx?)$/i, "")).replace(/\s+/g, " ").trim();
  if (!clean || clean.length > MAX_DOCUMENT_TITLE)
    throw new RangeError(`O título do documento precisa ter de 1 a ${MAX_DOCUMENT_TITLE} caracteres.`);
  return clean;
}

async function attachments(context: Context, api: ZernioPublishing, input: DraftInput) {
  if (!input.midia?.length) return {};
  await assertCan(context, "publicacao", "escrever", "Arquivos exigem a publicação ativada");
  const media = await loadMedia(context, api, input.midia);
  return { media, documentTitle: documentTitle(media, input.titulo_documento) };
}

const mediaWarnings = (media: Media[] = []) => media.flatMap((m) => m.warnings ?? []);

/** Valor de `destinos` para o perfil pessoal. */
export const PROFILE = "perfil";

type Account = { id: string; name: string };

/** Sem destino informado o Zernio usa o padrão da conta, que pode ser uma Page. */
async function assertProfileIsDefault(api: ZernioPublishing, account: Account) {
  const fallback = (await api.linkedInDestinations(account.id)).find((d) => d.isDefault);
  if (fallback?.urn?.startsWith("urn:li:organization:"))
    throw new ZernioError(
      `O destino padrão desta conta no Zernio é a Page ${fallback.name}, então não dá para publicar no perfil. ` +
        "Troque o padrão no Zernio ou informe `pagina`.",
    );
}

async function oneDestination(api: ZernioPublishing, account: Account, target: string) {
  if (target === PROFILE) {
    await assertProfileIsDefault(api, account);
    return { name: account.name };
  }
  const page = await api.linkedInPage(account.id, target);
  return { name: `Page ${page.name} (por ${account.name})`, organizationUrn: page.urn };
}

/** Sem `pagina` nem `destinos`, o post sai no perfil pessoal. */
async function destination(api: ZernioPublishing, account: Account, input: DraftInput) {
  if (input.pagina && input.destinos) throw new RangeError("Use `pagina` ou `destinos`, não os dois.");
  const targets = [...new Set(input.destinos ?? [input.pagina ?? PROFILE])];
  const found = [];
  for (const target of targets) found.push(await oneDestination(api, account, target));
  const [only] = found;
  if (found.length === 1 && only) return { accountName: only.name, organizationUrn: only.organizationUrn };
  return { accountName: found.map((d) => d.name).join(" + "), destinations: found };
}

/** Público e países só existem em Page; no perfil o LinkedIn recusa. */
function visibility(input: DraftInput, draft: Pick<Draft, "organizationUrn" | "destinations">) {
  const { publico, paises_visiveis: countries } = input;
  if (!publico && !countries) return {};
  const targets = draft.destinations ?? [draft];
  if (targets.some((t) => !t.organizationUrn))
    throw new RangeError("Público segmentado e restrição por país só valem em Page, não no perfil pessoal.");
  return {
    ...(publico && { audience: buildAudience(publico) }),
    ...(countries && { geoRestriction: { countries: countryCodes(countries) } }),
  };
}

const visibilityWarnings = ({ audience, geoRestriction }: Draft) =>
  [audience && AUDIENCE_WARNING, geoRestriction && GEO_WARNING].filter((w): w is string => Boolean(w));

/** Um `lnkd.in` vira o URN do post; o resto é só conferido. */
async function reshareTarget(input: string) {
  const short = /^https:\/\/lnkd\.in\//.test(input.trim());
  return checkReshare(short ? ((await findPostUrn(input)) ?? input) : input);
}

async function postOptions(input: DraftInput): Promise<PostOptions> {
  return {
    ...(input.repostar && { reshareUrl: await reshareTarget(input.repostar) }),
    ...(input.sem_previa_de_link && { disableLinkPreview: true }),
    ...(input.enquete && { poll: buildPoll(input.enquete) }),
  };
}

async function buildDraft(context: Context, input: DraftInput): Promise<{ draft: Draft; api: ZernioPublishing }> {
  const now = Date.now();
  const { fuso: timeZone } = await context.connections.getPreferences();
  const scheduledFor = input.agendar_para ? parseSchedule(input.agendar_para, now, timeZone) : undefined;
  const api = await zernioPublishing(context);
  const account = await api.linkedInAccount();
  const content = await writtenContent(api, account.id, input.texto, input.primeiro_comentario);
  const draft: Draft = {
    id: crypto.randomUUID(),
    ...content,
    ...(await attachments(context, api, input)),
    ...(await postOptions(input)),
    scheduledFor,
    timeZone,
    accountId: account.id,
    ...(await destination(api, account, input)),
    idempotencyKey: crypto.randomUUID(),
    status: "pendente",
    validated: false,
    ...(input.ficha && { traits: mergeTraits(undefined, input.ficha) }),
    createdAt: now,
    // um agendado precisa sobreviver até depois de sair
    expiresAt: (scheduledFor ?? now) + DRAFT_TTL_MS,
  };
  Object.assign(draft, visibility(input, draft));
  draft.warnings.push(...mediaWarnings(draft.media), ...visibilityWarnings(draft));
  if (account.others > 0)
    draft.warnings.push(`Há ${account.others + 1} contas do LinkedIn ativas no Zernio; usando ${account.name}.`);
  checkOptions(draft);
  return { draft, api };
}

export const approvalMessage = (draft: Draft, action?: string) =>
  formatApprovalMessage({
    action,
    account: draft.accountName,
    text: draft.preview,
    comment: draft.commentPreview,
    warnings: draft.warnings,
    scheduledFor: draft.scheduledFor,
    timeZone: draft.timeZone,
    media: draft.media,
    documentTitle: draft.documentTitle,
    options: draft,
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
