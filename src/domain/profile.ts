/** Perfil de escrita: quem a pessoa é, para quem escreve e como soa. Funções puras. */

export const PROFILE_LIMITS = { sobre: 500, publico: 300, objetivo: 200, item: 120, regra: 200, exemplo: 3000 };
export const MAX_TOPICS = 10;
export const MAX_AVOID = 15;
export const MAX_RULES = 20;
export const MAX_EXAMPLES = 5;

type Item = { id: string; texto: string };
export type Profile = {
  sobre: string | null;
  publico: string | null;
  objetivo: string | null;
  temas: string[];
  evitar: string[];
  regras: Item[];
  exemplos: Item[];
};
export type ProfilePatch = {
  sobre?: string | null;
  publico?: string | null;
  objetivo?: string | null;
  temas?: string[];
  evitar?: string[];
  adicionar_regras?: string[];
  remover_regras?: string[];
  adicionar_exemplos?: string[];
  remover_exemplos?: string[];
};

export const EMPTY_PROFILE: Profile = {
  sobre: null,
  publico: null,
  objetivo: null,
  temas: [],
  evitar: [],
  regras: [],
  exemplos: [],
};

const key = (text: string) => text.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR");

function checked(text: string, max: number, what: string): string {
  const clean = text.normalize("NFC").trim();
  if (!clean || clean.length > max) throw new RangeError(`${what}: use de 1 a ${max} caracteres.`);
  return clean;
}

/** `undefined` mantém; `null` ou vazio limpa. */
function field(current: string | null, next: string | null | undefined, max: number, what: string) {
  if (next === undefined) return current;
  return next?.trim() ? checked(next, max, what) : null;
}

function wordList(current: string[], next: string[] | undefined, max: number, what: string): string[] {
  if (!next) return current;
  const unique = new Map<string, string>();
  // a primeira grafia fica
  for (const text of next) if (!unique.has(key(text))) unique.set(key(text), checked(text, PROFILE_LIMITS.item, what));
  if (unique.size > max) throw new RangeError(`${what}: no máximo ${max}.`);
  return [...unique.values()];
}

type Change = { add?: string[]; remove?: string[]; size: number; max: number; what: string };

/** Tira antes de pôr, para trocar um item com a lista cheia. Repetido não entra duas vezes. */
function changeItems(current: Item[], { add = [], remove = [], size, max, what }: Change, newId: () => string) {
  const missing = remove.find((id) => !current.some((item) => item.id === id));
  if (missing) throw new RangeError(`${what}: não existe o item "${missing}". Veja meu_perfil.`);
  const items = current.filter((item) => !remove.includes(item.id));
  for (const text of add) {
    const texto = checked(text, size, what);
    if (!items.some((item) => key(item.texto) === key(texto))) items.push({ id: newId(), texto });
  }
  if (items.length > max) throw new RangeError(`${what}: no máximo ${max}. Remova algum antes.`);
  return items;
}

export function mergeProfile(current: Profile | undefined, patch: ProfilePatch, newId: () => string): Profile {
  if (Object.values(patch).every((value) => value === undefined)) throw new RangeError("Diga o que mudar no perfil.");
  const now = current ?? EMPTY_PROFILE;
  const { adicionar_regras, remover_regras, adicionar_exemplos, remover_exemplos } = patch;
  const rules = { add: adicionar_regras, remove: remover_regras, size: PROFILE_LIMITS.regra, max: MAX_RULES };
  const examples = {
    add: adicionar_exemplos,
    remove: remover_exemplos,
    size: PROFILE_LIMITS.exemplo,
    max: MAX_EXAMPLES,
  };
  return {
    sobre: field(now.sobre, patch.sobre, PROFILE_LIMITS.sobre, "Sobre"),
    publico: field(now.publico, patch.publico, PROFILE_LIMITS.publico, "Público"),
    objetivo: field(now.objetivo, patch.objetivo, PROFILE_LIMITS.objetivo, "Objetivo"),
    temas: wordList(now.temas, patch.temas, MAX_TOPICS, "Temas"),
    evitar: wordList(now.evitar, patch.evitar, MAX_AVOID, "Evitar"),
    regras: changeItems(now.regras, { ...rules, what: "Regras" }, newId),
    exemplos: changeItems(now.exemplos, { ...examples, what: "Exemplos" }, newId),
  };
}

/** O que falta perguntar, na ordem em que mais ajuda a escrever. */
export function missingFrom(profile: Profile): string[] {
  const fields = ["sobre", "publico", "objetivo", "temas", "exemplos", "regras"] as const;
  return fields.filter((name) => !profile[name]?.length);
}
