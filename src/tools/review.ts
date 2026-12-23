/** `revisar_texto`: aponta marcas de texto de IA antes de a pessoa ver o rascunho. Não reescreve nem guarda. */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { signsFor } from "../domain/ai-signs";
import { MAX_POST_LENGTH } from "../domain/drafts";
import { ownTexts } from "../domain/examples";
import { type Context, ok } from "./shared";

export async function reviewText({ connections }: Context, text: string) {
  const { exemplos } = await connections.getProfile();
  return signsFor(text, ownTexts(exemplos));
}

export function registerReview(server: McpServer, context: Context) {
  server.registerTool(
    "revisar_texto",
    {
      title: "Revisar marcas de IA",
      description:
        "Aponta marcas comuns de texto gerado por IA (contraste forçado, suspense, trios, travessão, palavras " +
        "infladas) e poupa o que a pessoa faz nos exemplos dela. Use antes de mostrar um rascunho. Não reescreve, " +
        "não guarda e não é detector de IA: lista vazia não prova que o texto soa humano.",
      inputSchema: z.object({ texto: z.string().min(1).max(MAX_POST_LENGTH) }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ texto }) => ok(await reviewText(context, texto)),
  );
}
