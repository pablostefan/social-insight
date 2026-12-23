/** Compara as características dos posts com o normal da própria pessoa. Funções puras; nada daqui é guardado. */
import { ENDINGS, FORMATS, normalizeTopic, OPENINGS, type Traits } from "./traits";

/** Antes disso o post ainda pode estar crescendo, e o Zernio só dá o acumulado. */
export const MIN_AGE_DAYS = 28;
/** Com menos posts não existe um "normal" para comparar. */
export const MIN_POSTS = 5;
/** Com menos posts na linha, só os números, sem porcentagem. */
export const MIN_FOR_ESTIMATE = 3;
/** Sem posts de fora da característica, ela seria comparada com ela mesma. */
const MIN_OUTSIDE = 2;
/** Para dizer "tende a": seis posts, cinco em cada seis do mesmo lado e um teste que concorde. */
const MIN_FOR_TREND = 6;
const TREND_SHARE = 5 / 6;
/** Quanto maior, mais o resultado de poucos posts é puxado para o normal. Escolha prudente, não medida. */
const PRIOR_POSTS = 4;

/** O que cada objetivo olha nos números do Zernio. */
export const GOAL_METRIC = { alcance: "impressions", conversa: "comments", perfil: "profileViews" } as const;

export const COMPARED = ["assunto", "abertura", "formato", "final"] as const;
export type Trait = (typeof COMPARED)[number];
export type Decision = "usar" | "testar" | "nao_usar";
/** Chave `característica:valor`. */
export type Decisions = Record<string, Decision>;
export type Measured = { urn: string; traits: Traits; value: number };

export type TestResult = "favoravel" | "desfavoravel" | "inconclusivo";

export type TraitRow = {
  caracteristica: Trait;
  valor: string;
  posts: number;
  acimaDoNormal: number;
  /** Diferença para o normal, já puxada para zero quando há poucos posts. */
  estimativaPorCento: number | null;
  situacao: "ideia" | "pista" | "tende_a_funcionar" | "tende_a_nao_funcionar" | "sem_comparacao";
  /** O resultado do teste desta característica para o mesmo objetivo, se houver. */
  teste: TestResult | null;
  /** Aparecem sempre nos mesmos posts: não dá para saber qual delas pesou. */
  sempreJuntoDe: string[];
  decisao: Decision | null;
};

export const decisionKey = (trait: Trait, value: string) => `${trait}:${value}`;

const LISTS: Record<Exclude<Trait, "assunto">, readonly string[]> = {
  abertura: OPENINGS,
  formato: FORMATS,
  final: ENDINGS,
};

/** Assunto é livre; o resto precisa estar na lista. */
export function checkValue(trait: Trait, value: string): string {
  if (trait === "assunto") return normalizeTopic(value);
  if (!LISTS[trait].includes(value)) throw new RangeError(`${trait} aceita: ${LISTS[trait].join(", ")}.`);
  return value;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const high = sorted[middle] ?? 0;
  return sorted.length % 2 ? high : ((sorted[middle - 1] ?? 0) + high) / 2;
}

type Scored = Measured & { above: boolean; below: boolean; ratio: number | null };

/** O normal de cada post é a mediana dos outros. Normal zero não permite porcentagem. */
const score = (posts: Measured[]): Scored[] =>
  posts.map((post) => {
    const normal = median(posts.filter((other) => other !== post).map((other) => other.value));
    return {
      ...post,
      above: post.value > normal,
      below: post.value < normal,
      ratio: normal > 0 ? post.value / normal : null,
    };
  });

function statusOf(size: number, total: number): TraitRow["situacao"] {
  if (total - size < MIN_OUTSIDE) return "sem_comparacao";
  return size < MIN_FOR_ESTIMATE ? "ideia" : "pista";
}

function trendOf(group: Scored[], total: number, test: TestResult | undefined): TraitRow["situacao"] {
  const basic = statusOf(group.length, total);
  if (basic !== "pista" || group.length < MIN_FOR_TREND) return basic;
  const above = group.filter((post) => post.above).length / group.length;
  const below = group.filter((post) => post.below).length / group.length;
  if (test === "favoravel" && above >= TREND_SHARE) return "tende_a_funcionar";
  if (test === "desfavoravel" && below >= TREND_SHARE) return "tende_a_nao_funcionar";
  return basic;
}

function estimate(group: Scored[], total: number): number | null {
  const ratios = group.flatMap(({ ratio }) => (ratio === null ? [] : [ratio]));
  if (statusOf(group.length, total) !== "pista" || ratios.length < group.length) return null;
  const shrink = group.length / (group.length + PRIOR_POSTS);
  return Math.round((median(ratios) - 1) * shrink * 100);
}

function groupByTrait(posts: Scored[]) {
  const groups = new Map<string, { trait: Trait; value: string; posts: Scored[] }>();
  for (const post of posts)
    for (const trait of COMPARED) {
      const value = post.traits[trait];
      if (!value) continue;
      const id = decisionKey(trait, value);
      const group = groups.get(id) ?? { trait, value, posts: [] };
      group.posts.push(post);
      groups.set(id, group);
    }
  return groups;
}

/** Uma linha por característica usada, da que tem mais posts para a que tem menos. */
export function compareTraits(
  posts: Measured[],
  decisions: Decisions,
  tests: Record<string, TestResult> = {},
): TraitRow[] {
  if (posts.length < MIN_POSTS) return [];
  const groups = groupByTrait(score(posts));
  const signature = (group: Scored[]) => group.map((p) => p.urn).join();
  const rows = [...groups].map(([id, group]) => ({
    caracteristica: group.trait,
    valor: group.value,
    posts: group.posts.length,
    acimaDoNormal: group.posts.filter((p) => p.above).length,
    estimativaPorCento: estimate(group.posts, posts.length),
    situacao: trendOf(group.posts, posts.length, tests[id]),
    teste: tests[id] ?? null,
    sempreJuntoDe: [...groups]
      .filter(([other, { posts: same }]) => other !== id && signature(same) === signature(group.posts))
      .map(([other]) => other),
    decisao: decisions[id] ?? null,
  }));
  return rows.sort((a, b) => b.posts - a.posts || a.valor.localeCompare(b.valor));
}

/** O que existe nas listas e a pessoa ainda não usou em nenhum post com ficha. */
export function neverUsed(all: Traits[]) {
  const unused = (values: readonly string[], trait: Trait) =>
    values.filter((value) => value !== "outra" && !all.some((traits) => traits[trait] === value));
  return {
    abertura: unused(LISTS.abertura, "abertura"),
    formato: unused(LISTS.formato, "formato"),
    final: unused(LISTS.final, "final"),
  };
}
