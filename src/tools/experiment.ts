/** Testes de característica: começar, acompanhar e encerrar. Um por vez. */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { COMPARED, checkValue, MIN_AGE_DAYS } from "../domain/comparison";
import {
  activeOf,
  type Carded,
  type Experiment,
  isCarded,
  keyOf,
  MAX_HYPOTHESIS,
  outcomeOf,
  SIDE,
  sidesOf,
  WINS_NEEDED,
} from "../domain/experiment";
import { daysBetween } from "../domain/period";
import { GOALS, MAX_TOPIC_LENGTH } from "../domain/traits";
import { isOld, measure } from "./measuring";
import { type Context, fail, guard, ok, READ_ONLY } from "./shared";

const LOCAL_WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const DUELS = SIDE * SIDE;
const CRITERION =
  `${SIDE} posts com a característica e ${SIDE} sem, cada um comparado com todos do outro lado (${DUELS} duelos). ` +
  `Favorável com ${WINS_NEEDED} vitórias ou mais; desfavorável com ${DUELS - WINS_NEEDED} ou menos. Mesmo sem ` +
  "diferença nenhuma, 1 em cada 10 testes daria favorável por sorte.";
const NO_NUMBERS =
  "O Zernio não tem o número destes posts. Se algum foi apagado do LinkedIn, tire com remover_post e outro ocupa a " +
  "vaga; ou encerre o teste.";
const NONE = "Não há teste em andamento. Comece um com iniciar_teste.";

const summary = (experiment: Experiment, posts: Carded[]) => {
  const { com, sem, next } = sidesOf(experiment, posts);
  const { inicio, fim: _fim, decisao: _decisao, ...rest } = experiment;
  return { ...rest, inicio: new Date(inicio).toISOString(), com: com.length, sem: sem.length, proximoPost: next };
};

/** O teste em andamento e de que lado deve ser o próximo post. Não lê números. */
export async function activeTest(connections: Context["connections"]) {
  const active = activeOf(await connections.listExperiments());
  return active ? summary(active, (await connections.listPosts()).filter(isCarded)) : null;
}

async function progress(context: Context) {
  const active = activeOf(await context.connections.listExperiments());
  if (!active) return fail(NONE);
  const posts = (await context.connections.listPosts()).filter(isCarded);
  const { com, sem, next } = sidesOf(active, posts);
  const base = { teste: summary(active, posts), criterio: CRITERION };
  if (next) return ok({ ...base, resultado: null, falta: "Publicar os posts que faltam." });
  if (![...com, ...sem].every(isOld))
    return ok({ ...base, resultado: null, falta: `Esperar todos os posts fazerem ${MIN_AGE_DAYS} dias.` });
  const { values, missing, stopped } = await measure(context, [...com, ...sem], active.objetivo);
  const numbers = (side: Carded[]) => side.flatMap(({ urn }) => values.get(urn) ?? []);
  const outcome = outcomeOf(numbers(com), numbers(sem));
  if (!outcome) return ok({ ...base, resultado: null, falta: stopped ?? NO_NUMBERS, semNumeros: missing });
  return ok({ ...base, ...outcome, duelos: DUELS, numeros: { com: numbers(com), sem: numbers(sem) } });
}

const START = z
  .object({
    caracteristica: z.enum(COMPARED),
    valor: z.string().min(1).max(MAX_TOPIC_LENGTH),
    objetivo: z.enum(GOALS).describe("O número que decide: impressões, comentários ou visitas ao perfil"),
    hipotese: z.string().min(10).max(MAX_HYPOTHESIS).describe("O que a pessoa espera que aconteça e por quê"),
    fonte: z
      .object({
        titulo: z.string().min(1).max(200),
        url: z.url({ protocol: /^https$/ }).max(500),
        data: z.string().describe("AAAA-MM-DD"),
      })
      .strict()
      .optional()
      .describe("Só quando a ideia veio de um estudo; sem ela, a origem são os posts da pessoa"),
  })
  .strict();

function toExperiment({ fonte, valor, ...input }: z.infer<typeof START>): Experiment {
  if (fonte) daysBetween(fonte.data, fonte.data, 1);
  return {
    ...input,
    valor: checkValue(input.caracteristica, valor),
    hipotese: input.hipotese.trim(),
    id: crypto.randomUUID().slice(0, 8),
    origem: fonte ? "de_fora" : "seus_posts",
    ...(fonte && { fonte }),
    inicio: Date.now(),
  };
}

function registerStart(server: McpServer, { connections }: Context) {
  server.registerTool(
    "iniciar_teste",
    {
      title: "Começar um teste",
      description:
        `Começa o teste de uma característica: ${SIDE} posts com ela e ${SIDE} sem, alternados, daqui em diante. ` +
        "Um por vez. Só chame depois que a pessoa aceitar a hipótese e o critério. Não publica nada.",
      inputSchema: START,
      annotations: LOCAL_WRITE,
    },
    async (input) =>
      guard(async () => {
        const experiment = toExperiment(input);
        if (!(await connections.startExperiment(experiment)))
          return fail("Já há um teste em andamento. Veja acompanhar_teste ou encerre com encerrar_teste.");
        return ok({ teste: await activeTest(connections), criterio: CRITERION });
      }),
  );
}

function registerProgress(server: McpServer, context: Context) {
  server.registerTool(
    "acompanhar_teste",
    {
      title: "Acompanhar o teste",
      description:
        "Mostra o teste em andamento, de que lado deve ser o próximo post e, quando todos tiverem idade, o resultado. " +
        `Só então lê os números, até ${SIDE * 2} posts. Nada disso é guardado.`,
      inputSchema: z.object({}),
      annotations: READ_ONLY,
    },
    async () => guard(() => progress(context)),
  );
}

function registerEnd(server: McpServer, { connections }: Context) {
  server.registerTool(
    "encerrar_teste",
    {
      title: "Encerrar o teste",
      description:
        "Encerra o teste em andamento com a decisão da pessoa: usar, nao_usar ou testar (repetir depois). Pode ser " +
        "antes do fim; aí use null se ela não decidiu. A decisão é dela: nunca chame por conta própria.",
      inputSchema: z.object({ decisao: z.enum(["usar", "testar", "nao_usar"]).nullable() }),
      annotations: LOCAL_WRITE,
    },
    async ({ decisao }) =>
      guard(async () => {
        const ended = await connections.endExperiment(decisao);
        if (!ended) return fail(NONE);
        return ok({ encerrado: ended.id, decisoes: await connections.decide(keyOf(ended), decisao) });
      }),
  );
}

export function registerExperiment(server: McpServer, context: Context) {
  registerStart(server, context);
  registerProgress(server, context);
  registerEnd(server, context);
}
