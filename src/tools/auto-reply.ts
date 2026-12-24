/** Resposta automática por palavra-chave: comenta sozinha, por isso cada criação ou mudança é aprovada. */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { AUTOMATION_PREFIX } from "../auth/auto-replies";
import { approvalHash, formatApprovalMessage, validateComment } from "../domain/drafts";
import { readableMentions } from "../domain/mentions";
import { quoted } from "../domain/text";
import type { Props } from "../env";
import { ZernioError } from "../zernio/api";
import type { Automation, AutoReply, ZernioEngagement } from "../zernio/engagement";
import { choice, confirm, type PublishingOptions } from "./approval";
import { markedComment } from "./draft-prepare";
import { CHAT_FIELD } from "./publishing";
import { assertCan, type Context, guard, limited, ok, resolvePost, zernioPublishing } from "./shared";

const SAVE = choice("Ligar", "Não ligar", "Ligar esta resposta automática?");
const REMOVE = choice("Apagar", "Manter", "Apagar esta resposta automática?");
/** A API não limita respostas; limitamos quantas ficam ligadas. */
const MAX_ACTIVE = 3;
const WARNING =
  "RESPONDE SOZINHA, sem pedir aprovação a cada comentário, até você pausar ou apagar. " +
  "Não há teto de respostas. No perfil demora cerca de 20 minutos.";

const ID = z.string().min(1).max(100).describe("Id, de listar_respostas_automaticas");
const WORDS = z.array(z.string().min(2).max(50)).min(1).max(10);
const TEXT = z.string().max(1250);

type Deps = { context: Context; props: Props; opts: PublishingOptions };

async function api(context: Context, level: "ler" | "escrever" = "escrever"): Promise<ZernioEngagement> {
  await assertCan(context, "comentarios", level);
  return zernioPublishing(context);
}

/** Só as do LinkedIn, com a conta de cada uma. */
async function linkedIn(zernio: ZernioEngagement) {
  const accounts = await zernio.linkedInAccounts();
  const all = await zernio.automations();
  return all.flatMap((a) => {
    const account = accounts.find((x) => x.id === a.trigger.accountId);
    return account ? [{ ...a, account }] : [];
  });
}

/** Só o formato que criamos aqui: outro publicaria algo que a prévia não mostra. */
function assertOurShape({ trigger, graph, orTriggers }: Automation) {
  const [node, ...others] = graph?.nodes ?? [];
  const simple = trigger.type === "comment.keyword" && trigger.filter?.right?.mode === "word";
  const onlyReply = node?.id === "reply" && !others.length && !node.config?.variations?.length;
  if (!simple || !onlyReply || orTriggers?.length || !trigger.platformPostId)
    throw new RangeError("Essa automação não foi criada aqui: mude-a no painel do Zernio.");
}

async function find(zernio: ZernioEngagement, automationId: string) {
  const found = (await linkedIn(zernio)).find((a) => a.id === automationId);
  if (!found) throw new RangeError("Não achei essa resposta automática. Veja listar_respostas_automaticas.");
  return found;
}

/** Como está no Zernio, sem sanear: é o que volta a ser gravado. */
const stored = (a: Automation) => ({
  keywords: a.trigger.filter?.right?.keywords ?? [],
  text: a.graph?.nodes?.find((n) => n.id === "reply")?.config?.text ?? "",
});

const view = (a: Automation) => ({
  id: a.id,
  ligada: a.status === "active",
  post: a.trigger.platformPostId ?? null,
  palavras: stored(a).keywords.map((w) => quoted(w, 50)),
  resposta: quoted(stored(a).text, 1250),
});

async function assertRoom(zernio: ZernioEngagement, except?: string) {
  const active = (await linkedIn(zernio)).filter((a) => a.status === "active" && a.id !== except);
  if (active.length >= MAX_ACTIVE)
    throw new RangeError(`Já há ${MAX_ACTIVE} respostas automáticas ligadas. Pause uma antes.`);
}

type Written = { content: string; preview: string; warnings: string[] };

const written = (zernio: ZernioEngagement, accountId: string, text: string) =>
  markedComment(zernio, accountId, validateComment(text));

/** O texto já gravado volta como está: a marcação nele foi resolvida quando entrou. */
const kept = (text: string): Written => ({ content: text, preview: readableMentions(text), warnings: [] });

type Account = { id: string; name: string };

async function approvalFor(account: Account, action: string, reply: AutoReply, shown: Written) {
  const words = reply.keywords.map((w) => quoted(w, 50)).join(", ");
  const full = `${action} no post ${reply.post}, quando o comentário tiver: ${words}`;
  const message = () =>
    formatApprovalMessage({
      action: full,
      account: account.name,
      text: shown.preview,
      warnings: [WARNING, ...shown.warnings],
    });
  const hash = await approvalHash(account.id, reply.text, "", [action, reply.post, reply.keywords]);
  return { message, hash };
}

type Create = { post: string; palavras: string[]; resposta: string; pagina?: string };

async function createProposal(context: Context, { post, palavras, resposta, pagina }: Create) {
  const zernio = await api(context);
  const { urn } = await resolvePost(post, await context.connections.listPosts());
  const account = pagina ? await zernio.pageAccount(pagina) : await zernio.linkedInAccount();
  if (!account.profileId) throw new ZernioError("O Zernio não informou o perfil desta conta.");
  const text = await written(zernio, account.id, resposta);
  const target = { accountId: account.id, profileId: account.profileId, post: urn };
  const reply = { ...target, keywords: palavras, text: text.content };
  await assertRoom(zernio);
  const run = () =>
    limited(context, "resposta_automatica", async () => {
      await zernio.createAutomation(`${AUTOMATION_PREFIX}${urn.split(":").at(-1)}`, reply);
      return ok({ situacao: "resposta automática ligada", post: urn });
    });
  return { draftId: `auto:${urn}`, ...(await approvalFor(account, "LIGAR resposta automática", reply, text)), run };
}

type Change = { id: string; palavras?: string[]; resposta?: string };

/** Sem palavras nem texto novos, só religa uma pausada. */
async function changeProposal(context: Context, { id, palavras, resposta }: Change) {
  const zernio = await api(context);
  const current = await find(zernio, id);
  assertOurShape(current);
  const { account } = current;
  if (!account.profileId) throw new ZernioError("O Zernio não informou o perfil desta conta.");
  const before = stored(current);
  const text = resposta === undefined ? kept(before.text) : await written(zernio, account.id, resposta);
  const reply = {
    accountId: account.id,
    profileId: account.profileId,
    post: current.trigger.platformPostId as string,
    keywords: palavras ?? before.keywords,
    text: text.content,
  };
  await assertRoom(zernio, id);
  const edits = palavras !== undefined || resposta !== undefined;
  const run = () =>
    limited(context, "resposta_automatica", async () => {
      if (edits) await zernio.updateAutomation(current, reply);
      await zernio.setAutomation(id, "activate");
      return ok({ id, situacao: "resposta automática ligada" });
    });
  const approval = await approvalFor(account, edits ? "ALTERAR e ligar resposta automática" : "RELIGAR", reply, text);
  return { draftId: `auto:${id}`, ...approval, run };
}

function registerCreate(server: McpServer, { context, props, opts }: Deps) {
  server.registerTool(
    "criar_resposta_automatica",
    {
      title: "Criar resposta automática",
      description:
        "Responde sozinha, num post, a comentários com as palavras-chave. Pede aprovação para ligar. " +
        "Para marcar, escreva @[link do perfil ou da empresa no LinkedIn] na resposta. " +
        "Só a pedido do dono.",
      inputSchema: z.object({
        post: z.string().min(1).max(2000),
        palavras: WORDS,
        resposta: TEXT,
        pagina: z
          .string()
          .regex(/^\d{1,20}$/)
          .optional(),
        ...CHAT_FIELD,
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async ({ aprovacao_no_chat: chat, ...input }, ctx) =>
      guard(async () => {
        const approval = await createProposal(context, input);
        return confirm({ context, props, opts, ctx, chat, choice: SAVE, ...approval });
      }),
  );
}

function registerChange(server: McpServer, { context, props, opts }: Deps) {
  server.registerTool(
    "alterar_resposta_automatica",
    {
      title: "Alterar ou religar resposta automática",
      description: "Muda palavras ou texto, ou religa uma pausada. Pede aprovação.",
      inputSchema: z.object({ id: ID, palavras: WORDS.optional(), resposta: TEXT.optional(), ...CHAT_FIELD }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async ({ aprovacao_no_chat: chat, ...input }, ctx) =>
      guard(async () => {
        const approval = await changeProposal(context, input);
        return confirm({ context, props, opts, ctx, chat, choice: SAVE, ...approval });
      }),
  );
}

function registerList(server: McpServer, context: Context) {
  server.registerTool(
    "listar_respostas_automaticas",
    {
      title: "Respostas automáticas",
      description: "Lista as respostas automáticas do Zernio e se estão ligadas.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => guard(async () => ok({ respostas: (await linkedIn(await api(context, "ler"))).map(view) })),
  );
}

/** Pausar só reduz o que acontece sozinho: não pede aprovação. */
function registerPause(server: McpServer, context: Context) {
  server.registerTool(
    "pausar_resposta_automatica",
    {
      title: "Pausar resposta automática",
      description: "Desliga na hora uma resposta automática.",
      inputSchema: z.object({ id: ID }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async ({ id }) =>
      guard(async () => {
        const zernio = await api(context);
        await zernio.setAutomation((await find(zernio, id)).id, "pause");
        return ok({ id, situacao: "pausada" });
      }),
  );
}

async function removeProposal(context: Context, id: string) {
  const zernio = await api(context);
  const found = await find(zernio, id);
  const current = view(found);
  const action = `APAGAR a resposta automática do post ${current.post ?? "(qualquer)"}`;
  const account = found.account.name;
  const text = readableMentions(current.resposta) || "(sem texto)";
  const message = () => formatApprovalMessage({ action, account, text, warnings: [] });
  const run = async () => {
    await zernio.deleteAutomation(id);
    return ok({ id, situacao: "apagada" });
  };
  return { draftId: `auto-delete:${id}`, message, hash: await approvalHash(account, text, "", [id]), run };
}

function registerRemove(server: McpServer, { context, props, opts }: Deps) {
  server.registerTool(
    "apagar_resposta_automatica",
    {
      title: "Apagar resposta automática",
      description: "Apaga uma resposta automática, depois da aprovação.",
      inputSchema: z.object({ id: ID, ...CHAT_FIELD }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    async ({ id, aprovacao_no_chat: chat }, ctx) =>
      guard(async () => {
        const approval = await removeProposal(context, id);
        return confirm({ context, props, opts, ctx, chat, choice: REMOVE, ...approval });
      }),
  );
}

export function registerAutoReply(server: McpServer, context: Context, props: Props, opts: PublishingOptions) {
  registerList(server, context);
  registerCreate(server, { context, props, opts });
  registerChange(server, { context, props, opts });
  registerPause(server, context);
  registerRemove(server, { context, props, opts });
}
