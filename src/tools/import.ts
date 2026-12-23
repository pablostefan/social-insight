/** `importar_post`: traz para o Zernio um post feito fora dele, para ter as métricas. */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { parsePostUrn } from "../domain/posts";
import { ZernioError } from "../zernio/api";
import type { Job } from "../zernio/published";
import { type Context, describePost, fail, guard, ok, zernioPublishing } from "./shared";

/** O Zernio aceita `activity` aqui, mesmo que as métricas peçam share ou ugcPost. */
function target(input: string) {
  const clean = input.trim();
  if (/^urn:li:(share|ugcPost|activity):\d{10,25}$/.test(clean)) return { postId: clean };
  const url = URL.canParse(clean) ? new URL(clean) : null;
  if (url?.protocol !== "https:" || !/(^|\.)(linkedin\.com|lnkd\.in)$/.test(url.hostname))
    throw new RangeError("Cole o link do post no LinkedIn ou o URN.");
  return { url: clean };
}

async function save(context: Context, job: Job) {
  if (job.status === "failed") return fail("O Zernio não conseguiu importar este post.");
  if (job.status !== "succeeded") return ok({ situacao: "em andamento: repita daqui a pouco" });
  const found = job.result?.post;
  const urn = parsePostUrn(found?.platformPostId ?? "") ?? parsePostUrn(found?.platformPostUrl ?? "");
  if (!job.result?.found || !urn)
    return fail(`O Zernio não achou o post${job.result?.warning ? ` (${job.result.warning.code})` : ""}.`);
  const post = { urn, origin: "link" as const };
  await context.connections.savePost(post);
  return ok({ importado: describePost(post), aviso: "As métricas podem demorar a aparecer." });
}

export function registerImport(server: McpServer, context: Context) {
  server.registerTool(
    "importar_post",
    {
      title: "Importar post antigo",
      description:
        "Traz um post seu feito fora do Zernio, pelo link, para ter as métricas. Só a pedido do dono, um por vez.",
      inputSchema: z.object({ post: z.string().min(1).max(2000) }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async ({ post }) =>
      guard(async () => {
        if (!(await context.connections.publishingEnabled()))
          throw new ZernioError(`Importar exige a publicação ativada em ${context.env.PUBLIC_URL}/conexoes`);
        const api = await zernioPublishing(context);
        const { id } = await api.linkedInAccount();
        return save(context, await api.settle(await api.importPost(id, target(post))));
      }),
  );
}
