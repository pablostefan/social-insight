/** `o_que_funciona` e `decidir_caracteristica`: a lista em que a pessoa decide o que repetir. */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  COMPARED,
  checkValue,
  compareTraits,
  decisionKey,
  GOAL_METRIC,
  type Measured,
  MIN_AGE_DAYS,
  MIN_POSTS,
  neverUsed,
} from "../domain/comparison";
import {
  activeOf,
  type Carded,
  type Experiment,
  fixedSides,
  type Goal,
  isCarded,
  keyOf,
  type Outcome,
  outcomeOf,
  SIDE,
  sidesOf,
} from "../domain/experiment";
import { dateOf, type SavedPost } from "../domain/posts";
import { GOALS, MAX_TOPIC_LENGTH } from "../domain/traits";
import { isOld, measure } from "./measuring";
import { type Context, guard, ok, READ_ONLY } from "./shared";

/** Uma leitura por post; deixa folga no limite de 100 por hora. */
const MAX_POSTS = 40;
const MAX_TEST_POSTS = 24;

/** Os testes encerrados que valem para este objetivo: o último de cada característica, do mais novo ao mais velho. */
function endedTests(experiments: Experiment[], goal: Goal): Experiment[] {
  const running = activeOf(experiments);
  // repetir o teste suspende o resultado antigo
  const ended = experiments.filter((e) => e.objetivo === goal && e.fim && (!running || keyOf(e) !== keyOf(running)));
  return [...new Map(ended.map((e) => [keyOf(e), e])).values()].reverse();
}

/** Resultado de cada teste completo, refeito com os números de agora. */
function testResults(tests: Experiment[], saved: SavedPost[], values: Map<string, number>) {
  const numbers = (side: SavedPost[]) => side.flatMap(({ urn }) => values.get(urn) ?? []);
  const results: Record<string, Outcome> = {};
  const unread: string[] = [];
  for (const test of tests) {
    const { com, sem } = fixedSides(test, saved);
    const outcome = outcomeOf(numbers(com), numbers(sem));
    if (outcome) results[keyOf(test)] = outcome.resultado;
    else if (test.posts?.com.length === SIDE && test.posts.sem.length === SIDE) unread.push(keyOf(test));
  }
  return { results, unread };
}

/** Posts de testes encerrados que já saíram dos mais recentes: lidos só para refazer o resultado do teste. */
function olderTestPosts(tests: Experiment[], saved: SavedPost[], chosen: SavedPost[]): SavedPost[] {
  const known = new Set(chosen.map((post) => post.urn));
  const posts = tests.flatMap((test) => Object.values(fixedSides(test, saved)).flat());
  return [...new Set(posts)].filter((post) => isOld(post) && !known.has(post.urn)).slice(0, MAX_TEST_POSTS);
}

/** Posts do teste em andamento: mostrar os números deles aqui seria dar o resultado parcial. */
function runningPosts(experiments: Experiment[], posts: Carded[]): Set<string> {
  const active = activeOf(experiments);
  if (!active) return new Set();
  const { com, sem } = sidesOf(active, posts);
  return new Set([...com, ...sem].map((post) => post.urn));
}

const notes = (measured: number, rows: number) =>
  measured < MIN_POSTS
    ? `Há ${measured} post(s) comparáveis; a comparação começa com ${MIN_POSTS}.`
    : `${rows} características comparadas em ${measured} posts. Quem compara muitas acha alguma por sorte: ` +
      "trate como pista, não como prova.";

async function whatWorks(context: Context, goal: Goal) {
  const saved = (await context.connections.listPosts()).sort((a, b) => dateOf(b).localeCompare(dateOf(a)));
  const carded = saved.filter(isCarded);
  const experiments = await context.connections.listExperiments();
  const testing = runningPosts(experiments, carded);
  const old = carded.filter((post) => isOld(post) && !testing.has(post.urn));
  const chosen = old.slice(0, MAX_POSTS);
  const tests = endedTests(experiments, goal);
  const reading = [...chosen, ...olderTestPosts(tests, saved, chosen)];
  const { values, missing, stopped } = await measure(context, reading, goal);
  const measured: Measured[] = chosen.flatMap(({ urn, traits }) => {
    const value = values.get(urn);
    return value === undefined ? [] : [{ urn, traits, value }];
  });
  const { results, unread } = testResults(tests, saved, values);
  const linhas = compareTraits(measured, await context.connections.getDecisions(), results);
  return ok({
    objetivo: goal,
    metrica: GOAL_METRIC[goal],
    postsComparados: measured.length,
    linhas,
    nuncaUsado: neverUsed(carded.map((post) => post.traits)),
    deFora: {
      semFichaConfirmada: saved.length - carded.length,
      emTeste: testing.size,
      comMenosDe28Dias: carded.filter((post) => !isOld(post) && !testing.has(post.urn)).length,
      alemDoLimite: Math.max(0, old.length - MAX_POSTS),
      semNumeros: missing,
      naoLidos: reading.length - values.size - missing.length,
      testesSemResultado: unread,
      semFormato: carded.filter((post) => !post.traits.formato).length,
    },
    ...(stopped && { leituraInterrompida: stopped }),
    aviso: notes(measured.length, linhas.length),
  });
}

function registerList(server: McpServer, context: Context) {
  server.registerTool(
    "o_que_funciona",
    {
      title: "O que funciona nos seus posts",
      description:
        `Compara as características dos posts com ficha confirmada e pelo menos ${MIN_AGE_DAYS} dias com o normal da ` +
        `própria pessoa. Gasta uma leitura por post (até ${MAX_POSTS}, mais ${MAX_TEST_POSTS} de testes antigos). Os números não são guardados.`,
      inputSchema: z.object({
        objetivo: z.enum(GOALS).describe("alcance: impressões; conversa: comentários; perfil: visitas ao perfil"),
      }),
      annotations: READ_ONLY,
    },
    async ({ objetivo }) => guard(() => whatWorks(context, objetivo)),
  );
}

function registerDecide(server: McpServer, { connections }: Context) {
  server.registerTool(
    "decidir_caracteristica",
    {
      title: "Decidir sobre uma característica",
      description:
        "Guarda o que a pessoa decidiu para uma característica: usar, testar ou não usar. A decisão é dela: " +
        "nunca chame por conta própria. null apaga.",
      inputSchema: z.object({
        caracteristica: z.enum(COMPARED),
        valor: z.string().min(1).max(MAX_TOPIC_LENGTH).describe("Como veio em o_que_funciona"),
        decisao: z.enum(["usar", "testar", "nao_usar"]).nullable(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ caracteristica, valor, decisao }) =>
      guard(async () => {
        const value = checkValue(caracteristica, valor);
        return ok({ decisoes: await connections.decide(decisionKey(caracteristica, value), decisao) });
      }),
  );
}

export function registerComparison(server: McpServer, context: Context) {
  registerList(server, context);
  registerDecide(server, context);
}
