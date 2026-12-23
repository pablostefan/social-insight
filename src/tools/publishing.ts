import { acceptedContent, inputResponse, type McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { MAX_COUNTRIES, STAFF_RANGES } from "../domain/audience";
import {
  approvalHash,
  canSend,
  type Draft,
  draftHash,
  formatApprovalMessage,
  MAX_COMMENT_LENGTH,
  MAX_POST_LENGTH,
  validateDraftText,
} from "../domain/drafts";
import { MAX_ALT_LENGTH, MAX_DOCUMENT_TITLE, MAX_IMAGES } from "../domain/media";
import { MAX_POLL_OPTION, MAX_POLL_QUESTION } from "../domain/options";
import { formatSchedule } from "../domain/schedule";
import type { Props } from "../env";
import {
  answered,
  askApproval,
  canElicit,
  choice,
  confirm,
  type ElicitationState,
  type PublishingOptions,
  type ToolReq,
} from "./approval";
import { ASK } from "./chat-approval";
import { assertSameFiles } from "./draft-media";
import { approvalMessage, checkWithZernio, prepareDraft } from "./draft-prepare";
import { draftStatus, submitDraft, trackDraft } from "./draft-send";
import { reviewText } from "./review";
import { assertCan, type Context, fail, guard, ok, READ_ONLY, zernioPublishing } from "./shared";
import { DRAFT_TRAITS } from "./traits";

const PUBLISH = choice("Publicar", "Não publicar", "Publicar este post?");
const SCHEDULE = choice("Agendar", "Não agendar", "Agendar este post?");

export const MEDIA_INPUT = z
  .array(
    z.object({
      id: z.string().min(1).max(100),
      descricao: z.string().max(MAX_ALT_LENGTH).optional(),
      capa: z.string().min(1).max(100).optional().describe("Id de uma imagem para a capa do vídeo"),
    }),
  )
  .max(MAX_IMAGES);

export const CHAT_FIELD = {
  aprovacao_no_chat: z
    .string()
    .max(20)
    .optional()
    .describe(
      'Só quando o formulário não aparece e o servidor permite. "pedir" devolve a prévia e um código; ' +
        "depois do sim do dono à prévia (de preferência num botão), repita a chamada com o código.",
    ),
};

export const DRAFT_FIELDS = {
  primeiro_comentario: z.string().max(MAX_COMMENT_LENGTH).optional(),
  midia: MEDIA_INPUT.optional(),
  titulo_documento: z.string().max(MAX_DOCUMENT_TITLE).optional(),
  agendar_para: z.string().max(40).optional(),
};

const LIST = z.array(z.string().min(1).max(100)).max(50).optional();
const COUNTRIES = z.array(z.string().length(2)).max(MAX_COUNTRIES).optional();

const NEW_POST_FIELDS = {
  destinos: z
    .array(z.string().regex(/^(perfil|\d{1,20})$/))
    .min(1)
    .max(5)
    .optional()
    .describe('Mesmo post em vários lugares: "perfil" e/ou números de Pages. A aprovação vale só para essa lista.'),
  publico: z
    .object({
      paises: COUNTRIES,
      locais: LIST.describe("Ids geo do LinkedIn"),
      idiomas: LIST.describe("Como pt-BR"),
      setores: LIST,
      funcoes: LIST,
      senioridades: LIST,
      tamanho_empresa: z.array(z.enum(STAFF_RANGES)).optional(),
      graus: LIST,
      areas_estudo: LIST,
      escolas: LIST,
    })
    .strict()
    .optional()
    .describe("Só Page. Os campos que não são países ou idiomas levam ids do LinkedIn informados pela pessoa."),
  paises_visiveis: COUNTRIES.describe("Só Page: apenas seguidores destes países veem."),
  repostar: z.string().max(2000).optional().describe("Link ou URN do post a repostar com este texto. Sem arquivos."),
  sem_previa_de_link: z.boolean().optional(),
  enquete: z
    .object({
      pergunta: z.string().max(MAX_POLL_QUESTION),
      opcoes: z.array(z.string().max(MAX_POLL_OPTION)).min(2).max(4),
      duracao_dias: z.number().int().optional().describe("1, 3, 7 (padrão) ou 14"),
    })
    .optional(),
};

function registerEnsaio(server: McpServer, context: Context, props: Props, opts: PublishingOptions) {
  server.registerTool(
    "ensaio_formulario",
    {
      title: "Ensaio do formulário de aprovação",
      description: "Testa o formulário (elicitation) sem publicar nada no LinkedIn.",
      inputSchema: z.object({ texto: z.string().max(MAX_POST_LENGTH).optional() }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ texto }, ctx) =>
      guard(async () => {
        const clean = validateDraftText(texto ?? "Ensaio de formulário\nSegunda linha de prévia.");
        const hash = await approvalHash("ensaio", clean);
        const view = inputResponse(ctx.mcpReq.inputResponses, "aprovacao");
        if (view.kind === "missing") {
          if (!canElicit(ctx as unknown as ToolReq, opts.era))
            return ok({ suportado: false, era: opts.era, publicou: false, motivo: "Cliente sem elicitation." });
          const message = formatApprovalMessage({ account: "ensaio", text: clean, warnings: [] });
          const state = { id: crypto.randomUUID(), userId: props.userId, hash };
          return askApproval(opts.codec, message, state, PUBLISH.schema);
        }
        const state = ctx.mcpReq.requestState<ElicitationState>();
        if (!state || state.userId !== props.userId || state.hash !== hash)
          return fail("Estado da aprovação inválido ou alterado.");
        if (!(await context.connections.consumeApproval(state.id)))
          return fail("Esta aprovação de ensaio já foi utilizada.");
        const accepted = acceptedContent(ctx.mcpReq.inputResponses, "aprovacao", PUBLISH.schema);
        const aprovado = view.kind === "elicit" && view.action === "accept" && accepted?.decisao === "Publicar";
        return ok({
          suportado: true,
          aprovado,
          acao: view.kind === "elicit" ? view.action : view.kind,
          publicou: false,
        });
      }),
  );
}

function registerPreparar(server: McpServer, context: Context) {
  server.registerTool(
    "preparar_post",
    {
      title: "Preparar rascunho",
      description:
        "Confere e salva um rascunho de post (expira em 7 dias). Não publica nada. " +
        "Para marcar, escreva @[link do perfil ou da empresa no LinkedIn]. " +
        "Arquivos: ids de enviar_midia (imagens, ou um vídeo, ou um documento PDF, Word ou PowerPoint). " +
        "Para agendar, agendar_para no fuso das preferências (AAAA-MM-DDTHH:MM).",
      inputSchema: z.object({
        texto: z.string().max(MAX_POST_LENGTH),
        pagina: z
          .string()
          .regex(/^\d{1,20}$/)
          .optional(),
        ...DRAFT_FIELDS,
        ...NEW_POST_FIELDS,
        ficha: DRAFT_TRAITS.optional().describe(
          "Características do post, para comparar os números depois. Sem formato: ele vem dos arquivos.",
        ),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (input) =>
      guard(async () => {
        const draft = await prepareDraft(context, input);
        const { sinais } = await reviewText(context, draft.preview);
        return ok({
          rascunho: {
            id: draft.id,
            conta: draft.accountName,
            status: draft.status,
            previa: draft.preview,
            primeiroComentario: draft.commentPreview ?? null,
            arquivos: (draft.media ?? []).map((m) => m.name),
            agendadoPara: draft.scheduledFor === undefined ? null : formatSchedule(draft.scheduledFor, draft.timeZone),
            avisos: draft.warnings,
            ficha: draft.traits ?? null,
            expiraEm: new Date(draft.expiresAt).toISOString(),
          },
          marcasDeIa: sinais,
          aviso: "Rascunho salvo sem publicar. Use publicar_post para aprovar no formulário.",
        });
      }),
  );
}

async function loadPublishableDraft(context: Context, draftId: string) {
  await assertCan(context, "publicacao");
  const draft = await context.connections.getDraft(draftId);
  if (!draft) return { error: fail("Rascunho não encontrado ou expirado.") };
  if (draft.status === "publicado")
    return { done: ok({ publicado: true, jaPublicado: true, ...draftStatus(draft).structuredContent }) };
  if (!canSend(draft, Date.now()))
    return { error: fail(`Este rascunho está em estado "${draft.status}". Consulte estado_da_publicacao.`) };
  return { draft };
}

/** Rascunho criado antes de ativar a publicação ainda não passou pelo Zernio. */
async function ensureValidated(context: Context, draft: Draft): Promise<Draft> {
  if (draft.validated) return draft;
  const found = await checkWithZernio(await zernioPublishing(context), draft);
  const patch = { validated: true, warnings: [...draft.warnings, ...found] };
  return (await context.connections.updateDraft(draft.id, patch)) ?? draft;
}

function registerPublicar(server: McpServer, context: Context, props: Props, opts: PublishingOptions) {
  server.registerTool(
    "publicar_post",
    {
      title: "Publicar ou agendar rascunho",
      description:
        "Pede confirmação em formulário (elicitation) com o conteúdo exato e publica, ou agenda, o rascunho aprovado.",
      inputSchema: z.object({ rascunho: z.string().min(1).max(100), ...CHAT_FIELD }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async ({ rascunho, aprovacao_no_chat: chat }, ctx) =>
      guard(async () => {
        const loaded = await loadPublishableDraft(context, rascunho);
        if (loaded.error) return loaded.error;
        if (loaded.done) return loaded.done;
        const request = ctx as unknown as ToolReq;
        // o Zernio só confere o conteúdo antes de mostrar o formulário
        const showing = chat === ASK || (!answered(request) && canElicit(request, opts.era));
        const draft = showing ? await ensureValidated(context, loaded.draft) : loaded.draft;
        return confirm({
          context,
          props,
          opts,
          ctx,
          chat,
          draftId: draft.id,
          hash: await draftHash(draft, "publicar"),
          choice: draft.scheduledFor === undefined ? PUBLISH : SCHEDULE,
          message: () => approvalMessage(draft),
          run: async () => {
            await assertSameFiles(draft.media);
            return submitDraft(context, draft);
          },
        });
      }),
  );
}

function registerEstado(server: McpServer, context: Context) {
  server.registerTool(
    "estado_da_publicacao",
    {
      title: "Estado da publicação",
      description: "Consulta o status atual e o link de um rascunho enviado ao Zernio e anota o resultado.",
      inputSchema: z.object({ rascunho: z.string().min(1).max(100) }),
      annotations: { ...READ_ONLY, readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async ({ rascunho }) =>
      guard(async () => {
        const draft = await context.connections.getDraft(rascunho);
        return draft ? trackDraft(context, draft) : fail("Rascunho não encontrado ou expirado.");
      }),
  );
}

export function registerPublishing(server: McpServer, context: Context, props: Props, opts: PublishingOptions) {
  registerEnsaio(server, context, props, opts);
  registerPreparar(server, context);
  registerPublicar(server, context, props, opts);
  registerEstado(server, context);
}
