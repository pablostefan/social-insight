/** Perfil de escrita: quem a pessoa é, para quem escreve e como soa. Funções puras. */
import {
  checkReclassified,
  checkRoom,
  type Example,
  type ExampleInput,
  type StoredExample,
  toExample,
  upgradeExample,
} from "./examples";

export const PROFILE_LIMITS = { sobre: 500, publico: 300, objetivo: 200, item: 120, regra: 200, exemplo: 3000 };
export const MAX_TOPICS = 10;
export const MAX_AVOID = 15;
export const MAX_RULES = 20;
/** Por pedido; o limite guardado é por tipo (`examples.ts`). */
export const MAX_EXAMPLES = 5;

/** `data`: dia (UTC) em que a regra foi gravada. */
type Item = { id: string; texto: string; data?: string };
export type Profile = {
  sobre: string | null;
  publico: string | null;
  objetivo: string | null;
  temas: string[];
  evitar: string[];
  regras: Item[];
  exemplos: Example[];
};
export type StoredProfile = Omit<Profile, "exemplos"> & { exemplos: StoredExample[] };
export type ProfilePatch = {
  sobre?: string | null;
  publico?: string | null;
  objetivo?: string | null;
  temas?: string[];
  evitar?: string[];
  adicionar_regras?: string[];
  remover_regras?: string[];
  adicionar_exemplos?: ExampleInput[];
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

export const upgradeProfile = (stored: StoredProfile): Profile => ({
  ...stored,
  exemplos: stored.exemplos.map(upgradeExample),
});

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

type New<T extends Item> = Omit<T, "id">;
type Change<T extends Item> = { add?: New<T>[]; remove?: string[]; size: number; what: string };
export type Stamp = { id: () => string; day: string };

/** Tira antes de pôr, para trocar um item com a lista cheia. Repetido não entra duas vezes. */
function changeItems<T extends Item>(current: T[], change: Change<T>, { id, day }: Stamp): T[] {
  const { add = [], remove = [], size, what } = change;
  const missing = remove.find((id) => !current.some((item) => item.id === id));
  if (missing) throw new RangeError(`${what}: não existe o item "${missing}". Veja meu_perfil.`);
  const items = current.filter((item) => !remove.includes(item.id));
  for (const item of add) {
    const texto = checked(item.texto, size, what);
    if (!items.some((known) => key(known.texto) === key(texto)))
      items.push({ ...item, id: id(), texto, data: day } as unknown as T);
  }
  return items;
}

export function mergeProfile(current: Profile | undefined, patch: ProfilePatch, stamp: Stamp): Profile {
  if (Object.values(patch).every((value) => value === undefined)) throw new RangeError("Diga o que mudar no perfil.");
  const now = current ?? EMPTY_PROFILE;
  const rules = {
    add: patch.adicionar_regras?.map((texto) => ({ texto })),
    remove: patch.remover_regras,
    size: PROFILE_LIMITS.regra,
    what: "Regras",
  };
  const examples = {
    add: patch.adicionar_exemplos?.map(toExample),
    remove: patch.remover_exemplos,
    size: PROFILE_LIMITS.exemplo,
    what: "Exemplos",
  };
  const kept = now.exemplos.filter(({ id }) => !patch.remover_exemplos?.includes(id));
  checkReclassified(kept, examples.add ?? []);
  const regras = changeItems(now.regras, rules, stamp);
  if (regras.length > MAX_RULES) throw new RangeError(`Regras: no máximo ${MAX_RULES}. Remova algum antes.`);
  const exemplos = changeItems(now.exemplos, examples, stamp);
  checkRoom(now.exemplos, exemplos);
  return {
    sobre: field(now.sobre, patch.sobre, PROFILE_LIMITS.sobre, "Sobre"),
    publico: field(now.publico, patch.publico, PROFILE_LIMITS.publico, "Público"),
    objetivo: field(now.objetivo, patch.objetivo, PROFILE_LIMITS.objetivo, "Objetivo"),
    temas: wordList(now.temas, patch.temas, MAX_TOPICS, "Temas"),
    evitar: wordList(now.evitar, patch.evitar, MAX_AVOID, "Evitar"),
    regras,
    exemplos,
  };
}

/** O que falta perguntar, na ordem em que mais ajuda a escrever. */
export function missingFrom(profile: Profile): string[] {
  const fields = ["sobre", "publico", "objetivo", "temas", "exemplos", "regras"] as const;
  const approved = profile.exemplos.some((example) => example.situacao === "aprovado");
  return fields.filter((name) => (name === "exemplos" ? !approved : !profile[name]?.length));
}
