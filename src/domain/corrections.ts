/** Registro do que a pessoa corrigiu nos rascunhos, para notar o que se repete. Funções puras. */
import type { TextType } from "./examples";

export const MAX_CORRECTIONS = 60;
export const MAX_PREFERENCE = 200;
export const MAX_SNIPPET = 300;
/** Escolha prática: uma vez pode ser do momento, duas parecem jeito. */
export const REPEATS_FOR_RULE = 2;
export const REASONS = ["estilo", "inventou"] as const;

export type Correction = {
  id: string;
  tipo: TextType;
  motivo: (typeof REASONS)[number];
  /** O que a correção mostra que ela prefere, em uma frase. */
  preferencia: string;
  antes?: string;
  depois?: string;
  /** Um dia (UTC) por vez em que aconteceu. */
  datas: string[];
  situacao: "nova" | "promovida" | "descartada";
};
export type CorrectionInput = Pick<Correction, "tipo" | "motivo" | "preferencia" | "antes" | "depois">;

export const isReady = ({ situacao, datas }: Correction) => situacao === "nova" && datas.length >= REPEATS_FOR_RULE;

const same = (a: string, b: string) => {
  const key = (text: string) => text.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR");
  return key(a) === key(b);
};

/** Responder ou escrever a alguém costuma citar essa pessoa: só de post se guarda trecho. */
function checkSnippets({ tipo, antes, depois }: CorrectionInput) {
  if ((antes || depois) && tipo !== "post")
    throw new RangeError(`Em "${tipo}" não guarde trecho, porque pode citar outra pessoa. Mande só a preferência.`);
}

/** Com a lista cheia, sai a mais antiga já resolvida; sem nenhuma, a mais antiga. */
function makeRoom(list: Correction[]): Correction[] {
  if (list.length < MAX_CORRECTIONS) return list;
  const leaving = list.find((c) => c.situacao !== "nova") ?? list[0];
  return list.filter((c) => c !== leaving);
}

/** Repetida, soma uma vez à que já existe em vez de criar outra. */
export function addCorrection(list: Correction[], input: CorrectionInput, id: string, day: string) {
  checkSnippets(input);
  const preferencia = input.preferencia.trim();
  if (!preferencia) throw new RangeError("Diga a preferência em uma frase.");
  const known = list.find((c) => c.situacao === "nova" && same(c.preferencia, preferencia));
  if (known) return repeatCorrection(list, known.id, day);
  const correction: Correction = { ...input, preferencia, id, datas: [day], situacao: "nova" };
  return { list: [...makeRoom(list), correction], correction };
}

export function repeatCorrection(list: Correction[], id: string, day: string) {
  const known = findNew(list, id);
  const correction = { ...known, datas: [...known.datas, day] };
  return { list: list.map((c) => (c.id === id ? correction : c)), correction };
}

/** Virou regra ou foi descartada: fica só a preferência, sem os trechos. */
export function closeCorrection(list: Correction[], id: string, situacao: "promovida" | "descartada") {
  const { antes: _before, depois: _after, ...rest } = findNew(list, id);
  return list.map((c) => (c.id === id ? { ...rest, situacao } : c));
}

function findNew(list: Correction[], id: string): Correction {
  const found = list.find((c) => c.id === id && c.situacao === "nova");
  if (!found) throw new RangeError(`Não há correção em aberto com o id "${id}". Veja minhas_correcoes.`);
  return found;
}
