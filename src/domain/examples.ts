/** Textos de exemplo do perfil: os que soam como a pessoa e os que ela recusou, por tipo. Funções puras. */

export const TEXT_TYPES = ["post", "comentario", "resposta", "mensagem", "outro"] as const;
export const ORIGINS = ["escrito_pela_pessoa", "aprovado_sem_mudanca", "aprovado_depois_de_corrigir"] as const;
/** Por tipo. Cada exemplo ocupa espaço na conversa toda vez que a IA escreve. */
export const MAX_APPROVED = 3;
export const MAX_REFUSED = 2;
export const MAX_REASON = 200;

export type TextType = (typeof TEXT_TYPES)[number];
export type Example = {
  id: string;
  texto: string;
  /** `outro` vale para qualquer tipo; é o caso dos gravados antes de haver tipos. */
  tipo: TextType;
  situacao: "aprovado" | "recusado";
  /** De onde veio o aprovado. */
  origem?: (typeof ORIGINS)[number];
  /** Por que ela recusou. */
  motivo?: string;
  data?: string;
};
export type ExampleInput = string | Omit<Example, "id" | "data">;
/** Como está gravado: antes só havia `id` e `texto`. */
export type StoredExample = Pick<Example, "id" | "texto"> & Partial<Example>;

export const upgradeExample = (stored: StoredExample): Example => ({
  tipo: "outro",
  situacao: "aprovado",
  ...(stored.situacao !== "recusado" && { origem: "escrito_pela_pessoa" }),
  ...stored,
});

export const toExample = (input: ExampleInput): Omit<Example, "id"> => {
  const { tipo, situacao, origem, motivo, texto } = upgradeExample({
    id: "",
    ...(typeof input === "string" ? { texto: input } : input),
  });
  if (typeof input !== "string" && input.situacao === "aprovado" && !input.origem)
    throw new RangeError("Exemplo aprovado precisa da origem: quem escreveu e se foi corrigido.");
  if (situacao === "recusado" && !motivo?.trim())
    throw new RangeError("Exemplo recusado precisa do motivo, nas palavras da pessoa.");
  return { texto, tipo, situacao, ...(situacao === "recusado" ? { motivo: motivo?.trim() } : { origem }) };
};

/** O mesmo texto com outro tipo ou situação seria ignorado em silêncio: melhor avisar. */
export function checkReclassified(kept: Example[], added: Omit<Example, "id">[]) {
  const clash = kept.find((old) =>
    added.some((e) => e.texto.trim() === old.texto && (e.tipo !== old.tipo || e.situacao !== old.situacao)),
  );
  if (clash)
    throw new RangeError(`Esse texto já é o exemplo "${clash.id}". Para reclassificar, mande remover_exemplos junto.`);
}

/** Só confere os grupos que cresceram: quem já tinha mais que o limite não perde nada. */
export function checkRoom(before: Example[], after: Example[]) {
  for (const tipo of TEXT_TYPES)
    for (const situacao of ["aprovado", "recusado"] as const) {
      const count = (list: Example[]) => list.filter((e) => e.tipo === tipo && e.situacao === situacao).length;
      const max = situacao === "aprovado" ? MAX_APPROVED : MAX_REFUSED;
      if (count(after) > max && count(after) > count(before))
        throw new RangeError(`Exemplos (${tipo}, ${situacao}): no máximo ${max}. Remova algum antes.`);
    }
}

export const examplesFor = (examples: Example[], tipo?: TextType) =>
  tipo ? examples.filter((example) => example.tipo === tipo || example.tipo === "outro") : examples;

/** Só o que ela mesma escreveu mostra o jeito dela: texto de IA aprovado pode trazer marcas de IA. */
export const ownTexts = (examples: Example[]) =>
  examples.filter((e) => e.situacao === "aprovado" && e.origem === "escrito_pela_pessoa").map((e) => e.texto);
