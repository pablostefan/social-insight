/** `editar_post` e `apagar_post`: mudam um post já publicado, um por vez e com aprovação. */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { approvalHash, formatApprovalMessage, MAX_POST_LENGTH } from "../domain/drafts";
import { parsePostUrn } from "../domain/posts";
import type { Props } from "../env";
import { ZernioError } from "../zernio/api";
import type { Job, ZernioPost, ZernioPublished } from "../zernio/published";
import { choice, confirm, type PublishingOptions } from "./approval";
import { writtenContent } from "./draft-prepare";
import { CHAT_FIELD } from "./publishing";
import { type Context, fail, guard, limited, ok, resolvePost, zernioPublishing } from "./shared";

const EDIT = choice("Editar", "Não editar", "Trocar o texto deste post publicado?");
const DELETE = choice("Apagar", "Manter", "Apagar este post do LinkedIn? Não dá para desfazer.");
/** Páginas de 100 posts publicados em que procuramos. */
const MAX_PAGES = 5;
/** O texto antigo é só referência: aparece o começo, para o novo caber inteiro na prévia. */
const OLD_TEXT_SHOWN = 400;

const excerpt = (text: string) => {
  const line = text.replace(/\n/g, " ⏎ ").replaceAll("|", "¦");
  return line.length > OLD_TEXT_SHOWN ? `${line.slice(0, OLD_TEXT_SHOWN)}… (${text.length} caracteres)` : line;
};

type Found = { postId: string; accountId: string; accountName: string; urn: string; text: string };
type Account = { id: string; name: string };

/** O texto vem do Zernio, que já devolveu o antigo logo depois de uma edição. */
const STALE_WARNING =
  "O texto atual mostrado é o que o Zernio tem; se o post foi editado, pode estar desatualizado. Confira no LinkedIn.";

/** Onde o post está de fato: perfil ou Page. */
async function placeOf(api: ZernioPublished, account: Account, post: ZernioPost): Promise<string> {
  const urn = post.platforms.find((p) => p.accountId === account.id)?.platformOptions?.organizationUrn;
  if (!urn) return account.name;
  const page = (await api.linkedInDestinations(account.id)).find((d) => d.urn === urn);
  return `Page ${page?.name ?? urn} (por ${account.name})`;
}

/** URN inteiro igual: um número cortado não pode escolher outro post. */
const matches = (post: ZernioPost, urn: string) =>
  post.platforms.some((p) => [p.platformPostId, p.platformPostUrl].some((v) => parsePostUrn(v ?? "") === urn));

async function found(api: ZernioPublished, account: Account, post: ZernioPost, urn: string): Promise<Found> {
  const leg = post.platforms.find((p) => p.accountId === account.id);
  const accountName = await placeOf(api, account, post);
  const text = leg?.customContent ?? post.content ?? "";
  return { postId: post.id, accountId: account.id, accountName, urn, text };
}

/** Só acha o que foi publicado pelo Zernio: é o único que ele sabe editar ou apagar. */
async function findPublished(context: Context, input: string): Promise<Found> {
  if (!(await context.connections.publishingEnabled()))
    throw new ZernioError(`Publicação desativada. Ative em ${context.env.PUBLIC_URL}/conexoes`);
  const { urn } = await resolvePost(input, await context.connections.listPosts());
  const api = await zernioPublishing(context);
  const account = await api.linkedInAccount();
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = { status: "published", accountId: account.id, include: "platformOptions" };
    const body = await api.listPosts({ ...query, ...(cursor && { cursor }) });
    const post = body.data.find((p) => matches(p, urn));
    // em vários lugares pela mesma conta o Zernio não deixa escolher qual cópia mudar
    if (post && post.platforms.filter((p) => p.accountId === account.id).length > 1)
      throw new RangeError("Este post saiu em vários lugares. Edite ou apague cada cópia direto no LinkedIn.");
    if (post) return found(api, account, post, urn);
    cursor = body.pagination?.hasMore ? (body.pagination.nextCursor ?? undefined) : undefined;
    if (!cursor) break;
  }
  throw new RangeError("Não achei este post entre os publicados pelo Zernio. Edite ou apague direto no LinkedIn.");
}

function outcome(job: Job, done: string, urn: string) {
  if (job.status === "failed")
    return fail(`O Zernio não concluiu: ${job.errors?.map((e) => e.code ?? e.message).join("; ") ?? "sem detalhe"}.`);
  return ok({ urn, situacao: job.status === "succeeded" ? done : "em andamento: confira no LinkedIn daqui a pouco" });
}

type Deps = { context: Context; props: Props; opts: PublishingOptions };
const POST = z.string().min(1).max(2000).describe("Link, URN ou apelido do post publicado");

function registerEditar(server: McpServer, { context, props, opts }: Deps) {
  server.registerTool(
    "editar_post",
    {
      title: "Editar o texto de um post publicado",
      description:
        "Troca só o texto de um post publicado pelo Zernio, depois da aprovação. O LinkedIn mostra 'editado'.",
      inputSchema: z.object({ post: POST, texto: z.string().max(MAX_POST_LENGTH), ...CHAT_FIELD }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    async ({ post, texto, aprovacao_no_chat: chat }, ctx) =>
      guard(async () => {
        const found = await findPublished(context, post);
        const api = await zernioPublishing(context);
        const next = await writtenContent(api, found.accountId, texto);
        const action = `EDITAR o post publicado ${found.urn}. Texto atual: ${excerpt(found.text)}`;
        const warnings = [...next.warnings, STALE_WARNING];
        const approval = { action, account: found.accountName, text: next.preview, warnings };
        return confirm({
          context,
          props,
          opts,
          ctx,
          chat,
          draftId: `edit:${found.postId}`,
          hash: await approvalHash(found.accountId, next.text, "", ["editar", found.postId, found.text]),
          choice: EDIT,
          message: () => formatApprovalMessage(approval),
          run: () =>
            limited(context, "editar", async () => {
              const job = await api.settle(await api.editPost(found.postId, found.accountId, next.text));
              return outcome(job, "texto trocado", found.urn);
            }),
        });
      }),
  );
}

function registerApagar(server: McpServer, { context, props, opts }: Deps) {
  server.registerTool(
    "apagar_post",
    {
      title: "Apagar um post publicado",
      description: "Apaga do LinkedIn um post publicado pelo Zernio, depois da aprovação. Não dá para desfazer.",
      inputSchema: z.object({ post: POST, ...CHAT_FIELD }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    async ({ post, aprovacao_no_chat: chat }, ctx) =>
      guard(async () => {
        const found = await findPublished(context, post);
        const action = `APAGAR do LinkedIn o post ${found.urn}. Não dá para desfazer`;
        const approval = { action, account: found.accountName, text: found.text, warnings: [STALE_WARNING] };
        return confirm({
          context,
          props,
          opts,
          ctx,
          chat,
          draftId: `delete:${found.postId}`,
          hash: await approvalHash(found.accountId, found.text, "", ["apagar", found.postId]),
          choice: DELETE,
          message: () => formatApprovalMessage(approval),
          run: () =>
            limited(context, "apagar", async () => {
              const api = await zernioPublishing(context);
              const job = await api.settle(await api.unpublishPost(found.postId, found.accountId));
              if (job.status === "succeeded") await context.connections.removePost(found.urn);
              return outcome(job, "apagado", found.urn);
            }),
        });
      }),
  );
}

export function registerPublished(server: McpServer, context: Context, props: Props, opts: PublishingOptions) {
  registerEditar(server, { context, props, opts });
  registerApagar(server, { context, props, opts });
}
