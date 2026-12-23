/** `classificar_post`: a ficha de um post salvo. */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { ENDINGS, FORMATS, GOALS, MAX_TOPIC_LENGTH, mergeTraits, OPENINGS } from "../domain/traits";
import { type Context, describePost, fail, guard, ok, resolvePost } from "./shared";

const FIELDS = {
  assunto: z
    .string()
    .min(1)
    .max(MAX_TOPIC_LENGTH)
    .optional()
    .describe("Curto. Reaproveite um de assuntosUsados (listar_posts) quando servir."),
  abertura: z.enum(OPENINGS).optional(),
  final: z.enum(ENDINGS).optional(),
  objetivo: z.enum(GOALS).optional().describe("Escolhido pela pessoa antes de publicar"),
  confirmada: z.boolean().optional().describe("true só depois que a pessoa conferiu a ficha"),
};

/** No rascunho o formato não é pedido: vem dos arquivos. */
export const DRAFT_TRAITS = z.object(FIELDS).strict();

export function registerTraits(server: McpServer, context: Context) {
  server.registerTool(
    "classificar_post",
    {
      title: "Ficha do post",
      description:
        "Guarda as características de um post salvo (assunto, abertura, final, formato, objetivo) para comparar depois. " +
        "Sugira a ficha à pessoa e só marque confirmada depois do sim. Não mexe no LinkedIn.",
      inputSchema: z.object({
        post: z.string().max(2000).describe("Apelido salvo, URN ou link"),
        ficha: z.object({ ...FIELDS, formato: z.enum(FORMATS).optional() }).strict(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ post, ficha }) =>
      guard(async () => {
        const saved = await context.connections.listPosts();
        const { urn } = await resolvePost(post, saved);
        const known = saved.find((p) => p.urn === urn);
        if (!known) return fail("Este post não está salvo. Use salvar_post antes.");
        const traits = mergeTraits(known.traits, ficha);
        await context.connections.savePost({ urn, traits });
        return ok({ post: describePost({ ...known, traits }) });
      }),
  );
}
