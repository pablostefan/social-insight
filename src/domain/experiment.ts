/** Teste de uma característica: posts com e sem ela, alternados, com critério fixado antes. Funções puras. */
import { type Decision, decisionKey, type TestResult, type Trait } from "./comparison";
import { type SavedPost, timeOf } from "./posts";
import type { GOALS, Traits } from "./traits";

/** Posts de cada lado. */
export const SIDE = 4;
/**
 * Cada post com a característica é comparado com cada um sem ela: 16 duelos. Se ela não fizesse diferença,
 * ganhar 13 ou mais aconteceria por sorte em 1 de cada 10 testes (7 das 70 ordens possíveis).
 */
export const WINS_NEEDED = 13;
export const MAX_HYPOTHESIS = 300;

export type Goal = (typeof GOALS)[number];
export type Source = { titulo: string; url: string; data: string };
export type Experiment = {
  id: string;
  caracteristica: Trait;
  valor: string;
  objetivo: Goal;
  hipotese: string;
  /** De onde veio a ideia: os posts da pessoa ou um estudo. */
  origem: "seus_posts" | "de_fora";
  fonte?: Source;
  inicio: number;
  fim?: number;
  /** Os posts de cada lado, fixados ao encerrar: mudar uma ficha depois não muda o resultado. */
  posts?: { com: string[]; sem: string[] };
  decisao?: Decision | null;
};
export type Carded = SavedPost & { traits: Traits };
export type Outcome = TestResult;

/** Sem a hora, o dia do início fica de fora: o post pode ter saído antes. */
function inWindow(post: SavedPost, { inicio, fim = Number.POSITIVE_INFINITY }: Experiment): boolean {
  const time = timeOf(post);
  return time > inicio && time <= fim;
}

/** Os posts que contaram num teste encerrado, mesmo que a ficha tenha mudado depois. */
export function fixedSides({ posts }: Experiment, saved: SavedPost[]) {
  const pick = (urns: string[] = []) => saved.filter((post) => urns.includes(post.urn));
  return { com: pick(posts?.com), sem: pick(posts?.sem) };
}

/** Os primeiros posts de cada lado depois do início. Os que deram origem à pista são anteriores e não contam. */
export function sidesOf(experiment: Experiment, posts: Carded[]) {
  const valid = posts
    .filter((post) => post.traits[experiment.caracteristica] && inWindow(post, experiment))
    .sort((a, b) => timeOf(a) - timeOf(b));
  const has = (post: Carded) => post.traits[experiment.caracteristica] === experiment.valor;
  const com = valid.filter(has);
  const sem = valid.filter((post) => !has(post));
  const last = valid.at(-1);
  return {
    com: com.slice(0, SIDE),
    sem: sem.slice(0, SIDE),
    next: nextSide(com.length, sem.length, last && has(last)),
  };
}

/** Alterna; se um lado ficou para trás, ele vem primeiro. */
function nextSide(com: number, sem: number, lastHad: boolean | undefined): "com" | "sem" | null {
  if (com >= SIDE && sem >= SIDE) return null;
  if (com >= SIDE) return "sem";
  if (sem >= SIDE) return "com";
  if (com !== sem) return com < sem ? "com" : "sem";
  return lastHad ? "sem" : "com";
}

/** `null` enquanto faltar post ou número. */
export function outcomeOf(withTrait: number[], without: number[]): { vitorias: number; resultado: Outcome } | null {
  if (withTrait.length < SIDE || without.length < SIDE) return null;
  let wins = 0;
  for (const a of withTrait) for (const b of without) wins += a > b ? 1 : a === b ? 0.5 : 0;
  const total = SIDE * SIDE;
  const resultado = wins >= WINS_NEEDED ? "favoravel" : total - wins >= WINS_NEEDED ? "desfavoravel" : "inconclusivo";
  return { vitorias: wins, resultado };
}

/** Fecha o teste com a decisão e fixa os posts que contaram. Só identificadores, nenhum número. */
export function endOf(experiment: Experiment, posts: Carded[], decisao: Decision | null, fim: number): Experiment {
  const { com, sem } = sidesOf(experiment, posts);
  const urns = (side: Carded[]) => side.map((post) => post.urn);
  return { ...experiment, fim, decisao, posts: { com: urns(com), sem: urns(sem) } };
}

export const isCarded = (post: SavedPost): post is Carded => post.traits?.confirmada === true;

export const activeOf = (experiments: Experiment[]) => experiments.find((experiment) => experiment.fim === undefined);

export const keyOf = (experiment: Experiment) => decisionKey(experiment.caracteristica, experiment.valor);
