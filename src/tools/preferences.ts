import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  MAX_LANGUAGE_LENGTH,
  MAX_TIMEZONE_LENGTH,
  MAX_TONE_LENGTH,
  mergePreferences,
  type Preferences,
} from "../domain/preferences";
import { type Context, guard, ok } from "./shared";

export function registerPreferences(server: McpServer, context: Context) {
  server.registerTool(
    "preferencias",
    {
      title: "Preferências",
      description:
        "Lê ou altera suas preferências no servidor (fuso horário, idioma e tom de escrita). " +
        "O fuso vale no agendamento e nas datas mostradas; os dias das métricas são contados em UTC pelo Zernio. " +
        "Vale para Claude, Codex e Antigravity.",
      inputSchema: z.object({
        fuso: z.string().max(MAX_TIMEZONE_LENGTH).optional().describe("Fuso horário IANA, ex.: America/Sao_Paulo"),
        idioma: z.string().max(MAX_LANGUAGE_LENGTH).optional().describe("Código de idioma, ex.: pt-BR ou en-US"),
        tom_de_escrita: z
          .string()
          .max(MAX_TONE_LENGTH)
          .nullable()
          .optional()
          .describe("Tom de escrita preferido, ou vazio/null para limpar"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ fuso, idioma, tom_de_escrita }) =>
      guard(async () => {
        const patch: Partial<Preferences> = {};
        if (fuso !== undefined) patch.fuso = fuso;
        if (idioma !== undefined) patch.idioma = idioma;
        if (tom_de_escrita !== undefined) patch.tomDeEscrita = tom_de_escrita;
        const atualizado = Object.keys(patch).length > 0;
        if (atualizado) mergePreferences(undefined, patch);
        const preferencias = atualizado
          ? await context.connections.updatePreferences(patch)
          : await context.connections.getPreferences();
        return ok({ preferencias, atualizado, gerenciar: `${context.env.PUBLIC_URL}/conexoes` });
      }),
  );
}
