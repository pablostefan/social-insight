import {
  acceptedContent,
  inputRequired,
  inputResponse,
  type McpServer,
  type RequestStateCodec,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  approvalHash,
  canSend,
  type Draft,
  formatApprovalMessage,
  MAX_COMMENT_LENGTH,
  MAX_POST_LENGTH,
  validateDraftText,
} from "../domain/drafts";
import type { Props } from "../env";
import { approvalMessage, checkWithZernio, prepareDraft } from "./draft-prepare";
import { draftStatus, submitDraft, trackDraft } from "./draft-send";
import { type Context, fail, guard, ok, READ_ONLY, zernioPublishing } from "./shared";

export type ElicitationState = { id: string; userId: string; hash: string; draftId?: string };
export type PublishingOptions = {
  era: "legacy" | "modern";
  codec: RequestStateCodec<ElicitationState>;
};

const DECISION_SCHEMA = z.object({
  decisao: z.enum(["Publicar", "Não publicar"]).describe("Publicar este texto?"),
});

type ToolReq = {
  mcpReq: {
    envelope?: Record<string, unknown>;
    inputResponses?: Record<string, unknown>;
    requestState: <T = unknown>() => T | undefined;
  };
};

function canElicit(ctx: ToolReq, era: "legacy" | "modern"): boolean {
  if (era !== "modern") return false;
  const caps = ctx.mcpReq.envelope?.["io.modelcontextprotocol/clientCapabilities"] as
    | { elicitation?: unknown }
    | undefined;
  return Boolean(caps?.elicitation);
}

async function askApproval(codec: RequestStateCodec<ElicitationState>, message: string, state: ElicitationState) {
  return inputRequired({
    inputRequests: {
      aprovacao: inputRequired.elicit({
        message,
        requestedSchema: DECISION_SCHEMA,
      }),
    },
    requestState: await codec.mint(state),
  });
}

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
          return askApproval(opts.codec, message, { id: crypto.randomUUID(), userId: props.userId, hash });
        }
        const state = ctx.mcpReq.requestState<ElicitationState>();
        if (!state || state.userId !== props.userId || state.hash !== hash)
          return fail("Estado da aprovação inválido ou alterado.");
        if (!(await context.connections.consumeApproval(state.id)))
          return fail("Esta aprovação de ensaio já foi utilizada.");
        const accepted = acceptedContent(ctx.mcpReq.inputResponses, "aprovacao", DECISION_SCHEMA);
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
        "Confere e salva um rascunho de post de texto (expira em 7 dias). Não publica nada. " +
        "Para marcar, escreva @[link do perfil ou da empresa no LinkedIn].",
      inputSchema: z.object({
        texto: z.string().max(MAX_POST_LENGTH),
        primeiro_comentario: z.string().max(MAX_COMMENT_LENGTH).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (input) =>
      guard(async () => {
        const draft = await prepareDraft(context, input);
        return ok({
          rascunho: {
            id: draft.id,
            conta: draft.accountName,
            status: draft.status,
            previa: draft.preview,
            primeiroComentario: draft.commentPreview ?? null,
            avisos: draft.warnings,
            expiraEm: new Date(draft.expiresAt).toISOString(),
          },
          aviso: "Rascunho salvo sem publicar. Use publicar_post para aprovar no formulário.",
        });
      }),
  );
}

async function loadPublishableDraft(context: Context, draftId: string) {
  if (!(await context.connections.publishingEnabled()))
    return { error: fail(`Publicação desativada. Ative em ${context.env.PUBLIC_URL}/conexoes`) };
  const draft = await context.connections.getDraft(draftId);
  if (!draft) return { error: fail("Rascunho não encontrado ou expirado.") };
  if (draft.status === "publicado")
    return { done: ok({ publicado: true, jaPublicado: true, ...draftStatus(draft).structuredContent }) };
  if (!canSend(draft, Date.now()))
    return { error: fail(`Este rascunho está em estado "${draft.status}". Consulte estado_da_publicacao.`) };
  return { draft };
}

async function handlePublishResponse(
  context: Context,
  props: Props,
  draft: Draft,
  hash: string,
  ctx: ToolReq,
  view: ReturnType<typeof inputResponse>,
) {
  const state = ctx.mcpReq.requestState<ElicitationState>();
  if (!state || state.userId !== props.userId || state.draftId !== draft.id || state.hash !== hash)
    return fail("Aprovação inválida ou não corresponde a este rascunho.");
  const accepted = acceptedContent(ctx.mcpReq.inputResponses, "aprovacao", DECISION_SCHEMA);
  const action = view.kind === "elicit" ? view.action : view.kind;
  if (action !== "accept" || accepted?.decisao !== "Publicar")
    return ok({ publicado: false, acao: action, motivo: "não aprovado no formulário" });
  if (!(await context.connections.consumeApproval(state.id)))
    return fail("Aprovação já utilizada. Inicie uma nova confirmação.");
  return submitDraft(context, draft);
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
      title: "Publicar rascunho",
      description: "Pede confirmação em formulário (elicitation) com o texto exato e publica o rascunho aprovado.",
      inputSchema: z.object({ rascunho: z.string().min(1).max(100) }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async ({ rascunho }, ctx) =>
      guard(async () => {
        const loaded = await loadPublishableDraft(context, rascunho);
        if (loaded.error) return loaded.error;
        if (loaded.done) return loaded.done;
        const view = inputResponse(ctx.mcpReq.inputResponses, "aprovacao");
        const hashOf = (d: Draft) => approvalHash(d.accountId, d.text, d.firstComment);
        if (view.kind !== "missing") {
          const hash = await hashOf(loaded.draft);
          return handlePublishResponse(context, props, loaded.draft, hash, ctx as unknown as ToolReq, view);
        }
        if (!canElicit(ctx as unknown as ToolReq, opts.era))
          return fail("Este programa não suporta formulário de aprovação (elicitation). Publicação bloqueada.");
        const draft = await ensureValidated(context, loaded.draft);
        return askApproval(opts.codec, approvalMessage(draft), {
          id: crypto.randomUUID(),
          userId: props.userId,
          draftId: draft.id,
          hash: await hashOf(draft),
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
