/** `quando_postar`: melhor horário e quanto tempo um post continua rendendo. Só leitura. */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { type AgeRow, type SlotRow, sampleWarning, toZone } from "../domain/timing";
import { zoneLabel } from "../domain/zones";
import { type Context, guard, ok, READ_ONLY, zernio } from "./shared";

const DAY_MS = 86_400_000;
/** O Zernio aceita janelas agrupadas de até 92 dias. */
const MAX_DAYS = 92;

const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);

async function timing(context: Context, days: number) {
  const { api, accountId } = await zernio(context);
  const now = Date.now();
  const range = { accountId, fromDate: isoDay(now - (days - 1) * DAY_MS), toDate: isoDay(now) };
  const slots = await api.grouped<SlotRow>("dayOfWeek,hour", range);
  const ages = await api.grouped<AgeRow>("postAge", range);
  const { fuso } = await context.connections.getPreferences();
  const posts = slots.reduce((total, row) => total + row.postCount, 0);
  return ok({
    periodo: { de: range.fromDate, ate: range.toDate },
    posts,
    aviso: sampleWarning(posts),
    horarios: slots.map((row) => toZone(row, fuso, now)),
    vidaUtil: ages.map((a) => ({ idade: a.postAge, posts: a.postCount, metricas: a.metrics })),
    observacao:
      `Horários em ${zoneLabel(fuso, now)}; o período é contado em dias UTC pelo Zernio. ` +
      "vidaUtil: parte do engajamento final alcançada em cada idade do post.",
  });
}

export function registerTiming(server: McpServer, context: Context) {
  server.registerTool(
    "quando_postar",
    {
      title: "Melhor horário e vida útil",
      description: "Desempenho por dia e hora de publicação e quanto tempo os posts continuam rendendo.",
      inputSchema: z.object({ dias: z.number().int().min(7).max(MAX_DAYS).optional() }),
      annotations: READ_ONLY,
    },
    async ({ dias }) => guard(() => timing(context, dias ?? MAX_DAYS)),
  );
}
