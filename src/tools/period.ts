import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { dailyChange, daysBetween, previousDay } from "../domain/period";
import { dateOf, normalizePostMetrics } from "../domain/posts";
import { CLICKS_NOTE, type Context, firstRow, guard, ok, READ_ONLY, zernio } from "./shared";

const MAX_DAYS = 366;
const MAX_REACH_DAYS = 31;
const MAX_POSTS_SUMMED = 10;

const UTC_NOTE = "O Zernio conta os dias das métricas em UTC, não no fuso das preferências.";

const range = {
  inicio: z.string().describe("Primeiro dia, AAAA-MM-DD (UTC)"),
  fim: z.string().describe("Último dia, AAAA-MM-DD (UTC)"),
};

const sum = (values: (number | null | undefined)[]) => {
  const known = values.filter((v): v is number => typeof v === "number");
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
};

export function registerPeriod(server: McpServer, context: Context) {
  server.registerTool(
    "resumo_do_periodo",
    {
      title: "Resumo do período",
      description:
        "Impressões, alcance, reações, comentários, compartilhamentos, salvamentos, envios e seguidores entre duas datas. " +
        "Também soma cliques e visitas ao perfil dos posts salvos publicados no período.",
      inputSchema: z.object(range),
      annotations: READ_ONLY,
    },
    async ({ inicio, fim }) =>
      guard(async () => {
        daysBetween(inicio, fim, MAX_DAYS);
        const { api, accountId } = await zernio(context);
        const totals = await api.accountTotals(accountId, inicio, fim);
        const followers = firstRow(await api.followerTotals(accountId, inicio, fim));
        const inRange = (await context.connections.listPosts()).filter((p) => dateOf(p) >= inicio && dateOf(p) <= fim);
        const summed = [];
        for (const post of inRange.slice(0, MAX_POSTS_SUMMED))
          summed.push(normalizePostMetrics(firstRow(await api.postTotals(accountId, post.urn))));
        return ok({
          periodo: { inicio, fim, fuso: "UTC" },
          observacaoDoFuso: UTC_NOTE,
          totais: firstRow(totals),
          indisponiveis: totals.unavailable,
          seguidores: {
            noFim: followers.followers ?? null,
            saldo: followers.followersGrowth ?? null,
          },
          postsSalvosNoPeriodo: {
            quantos: inRange.length,
            somados: summed.length,
            cliques: sum(summed.map((m) => m.clicks)),
            visitasAoPerfil: sum(summed.map((m) => m.profileViews)),
            observacao: `Acumulado desde a publicação de cada post, não só dentro do período. ${CLICKS_NOTE}`,
          },
        });
      }),
  );

  server.registerTool(
    "serie_diaria",
    {
      title: "Série diária",
      description:
        `Impressões e seguidores por dia. Com \`alcance\`, traz também o alcance de cada dia (até ${MAX_REACH_DAYS} dias). ` +
        "Somar o alcance dos dias não dá o alcance do período.",
      inputSchema: z.object({ ...range, alcance: z.boolean().optional() }),
      annotations: READ_ONLY,
    },
    async ({ inicio, fim, alcance }) =>
      guard(async () => {
        const days = daysBetween(inicio, fim, alcance ? MAX_REACH_DAYS : MAX_DAYS);
        const { api, accountId } = await zernio(context);
        const impressions = (await api.dailyImpressions(accountId, inicio, fim)).rows;
        // a véspera dá o saldo do primeiro dia, se couber no limite do Zernio
        const from = days.length < MAX_DAYS ? previousDay(inicio) : inicio;
        const followers = (await api.dailyFollowers(accountId, from, fim)).rows;
        const byDay = new Map(followers.map((r) => [r.date, r.metrics.followers]));
        const reach = new Map<string, number | null>();
        if (alcance) for (const day of days) reach.set(day, firstRow(await api.reachOn(accountId, day)).reach ?? null);
        const on = (day: string) => impressions.find((r) => r.date === day)?.metrics;
        return ok({
          fuso: "UTC",
          observacaoDoFuso: UTC_NOTE,
          dias: days.map((day) => ({
            data: day,
            impressoes: on(day)?.impressions ?? null,
            seguidores: byDay.get(day) ?? null,
            saldoDeSeguidores: dailyChange(day, byDay),
            ...(alcance ? { alcance: reach.get(day) ?? null } : {}),
          })),
        });
      }),
  );
}
