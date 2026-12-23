/** Ficha do post: as características que depois são comparadas com os números. Funções puras. */
import type { Media } from "./media";

export const OPENINGS = [
  "problema_real",
  "experimento",
  "projeto_proprio",
  "conquista",
  "opiniao",
  "noticia_ou_estudo",
  "pergunta",
  "outra",
] as const;
export const ENDINGS = ["pergunta_especifica", "pergunta_aberta", "convite", "sem_chamada"] as const;
export const FORMATS = ["texto", "imagem", "video", "documento", "enquete", "repost"] as const;
export const GOALS = ["alcance", "conversa", "perfil"] as const;
export const MAX_TOPIC_LENGTH = 40;

export type Format = (typeof FORMATS)[number];
export type Traits = {
  assunto?: string;
  abertura?: (typeof OPENINGS)[number];
  final?: (typeof ENDINGS)[number];
  formato?: Format;
  objetivo?: (typeof GOALS)[number];
  /** A pessoa conferiu; sem isso é só sugestão da IA. */
  confirmada: boolean;
};
export type TraitsInput = Partial<Traits>;

/** Mesmo assunto escrito de outro jeito não vira outro grupo. */
export function normalizeTopic(value: string): string {
  const clean = value.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR");
  if (!clean || clean.length > MAX_TOPIC_LENGTH)
    throw new RangeError(`O assunto precisa ter de 1 a ${MAX_TOPIC_LENGTH} caracteres.`);
  return clean;
}

/** Junta a mudança à ficha. O que muda sem a pessoa confirmar volta a ser sugestão. */
export function mergeTraits(current: Traits | undefined, input: TraitsInput): Traits {
  const { confirmada, ...given } = input;
  const patch = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined)) as TraitsInput;
  if (patch.assunto !== undefined) patch.assunto = normalizeTopic(patch.assunto);
  if (!Object.keys(patch).length && confirmada === undefined) throw new RangeError("Diga ao menos um campo da ficha.");
  const before = current ?? { confirmada: false };
  const changed = Object.entries(patch).some(([key, value]) => before[key as keyof Traits] !== value);
  return { ...before, ...patch, confirmada: confirmada ?? (before.confirmada && !changed) };
}

type Content = { media?: Pick<Media, "kind">[]; poll?: unknown; reshareUrl?: string };

/** O formato vem do que foi enviado, não da opinião da IA. */
export function formatOf({ media, poll, reshareUrl }: Content): Format {
  if (poll) return "enquete";
  if (reshareUrl) return "repost";
  const names = { image: "imagem", video: "video", document: "documento" } as const;
  const [first] = media ?? [];
  return first ? names[first.kind] : "texto";
}

/** Assuntos já usados, do mais comum para o menos, para a IA repetir o nome em vez de criar outro. */
export function topicsOf(posts: { traits?: Traits }[]): string[] {
  const count = new Map<string, number>();
  for (const { traits } of posts) if (traits?.assunto) count.set(traits.assunto, (count.get(traits.assunto) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([topic]) => topic);
}
