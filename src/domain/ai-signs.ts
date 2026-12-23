/** Marcas comuns de texto gerado por IA, em português e inglês. Funções puras: apontam, nunca corrigem. */

export type SignRule =
  | "caracteres_invisiveis"
  | "travessao"
  | "nao_e_x_e_y"
  | "ponte_de_suspense"
  | "sinceridade_anunciada"
  | "autoridade_sem_fonte"
  | "anuncio"
  | "palavras_infladas"
  | "pergunta_generica"
  | "licao_no_fim"
  | "conector_de_redacao"
  | "trios"
  | "frases_picadas"
  | "comeco_repetido"
  | "formatacao"
  | "emoji_como_marcador"
  | "hashtags_demais";

export type Sign = { regra: SignRule; trecho: string; dica: string };

const SNIPPET = 80;
const FEW_WORDS = 3;
const MANY = 3;

/** Uma palavra dessas não quer dizer nada; três no mesmo texto, sim. */
const INFLATED =
  /(?<!\p{L})(alavanc\p{L}+|potencializ\p{L}+|robust[oa]s?|crucia(?:l|is)|fundamenta(?:l|is)|essencia(?:l|is)|abrangentes?|destrav\p{L}+|jornadas?|ecossistemas?|paradigmas?|transformador\p{L}*|sinergias?|insights?|impulsion\p{L}+|foment\p{L}+|revolucion\p{L}+|divisor de águas|virada de chave|leverag\p{L}+|seamless\p{L}*|robust|delv\p{L}+|landscape|pivotal|game.?changer|unlock\p{L}*|harness\p{L}*)(?!\p{L})/giu;

type Pattern = { regra: SignRule; pattern: RegExp; dica: string };

const PATTERNS: Pattern[] = [
  {
    regra: "nao_e_x_e_y",
    pattern:
      /(?<!\p{L})(não (?:é|foi|se trata de) (?:só |apenas |somente )?[^.!?\n]{2,80}(?:[,;:]\s*(?:é|foi|trata-se|mas sim)|\.\s*É)(?!\p{L})|não (\p{L}{4,}) [^.!?\n]{2,80}[.,;:]\s*\2(?!\p{L})|(?:it's|it is|this is) not (?:just |only )?[^.!?\n]{2,80}[.,;:]\s*it(?:'s| is)(?!\p{L}))/iu,
    dica: "Diga só a parte que é verdade, a menos que alguém tenha mesmo dito o contrário.",
  },
  {
    regra: "ponte_de_suspense",
    pattern:
      /(?<!\p{L})((?:o )?resultado[?:]|o melhor\?|o motivo\?|plot twist|spoiler:|e sabe o que|aqui está o que|a verdade é que|eis (?:o que|a questão)|the result\?|here's the thing|here's what)/iu,
    dica: "Vá direto ao que aconteceu.",
  },
  {
    regra: "sinceridade_anunciada",
    pattern:
      /(?<!\p{L})(confesso que|vou ser (?:bem )?(?:sincer[oa]|honest[oa])|preciso admitir|sendo (?:bem |muito )?(?:sincer[oa]|honest[oa])|i'll be honest|to be honest)/iu,
    dica: "Troque pelo fato que faria a pessoa acreditar.",
  },
  {
    regra: "autoridade_sem_fonte",
    pattern:
      /(?<!\p{L})((?:estudos|pesquisas|especialistas|dados) (?:mostram|indicam|apontam|dizem|comprovam)|studies show|experts (?:say|agree))/iu,
    dica: "Diga qual estudo e quando, ou tire.",
  },
  {
    regra: "anuncio",
    pattern:
      /(?<!\p{L})(hoje (?:eu )?(?:quero|vim|vou) (?:falar|compartilhar|contar)|é com (?:muit[ao]|grande|enorme) (?:alegria|satisfação|orgulho|prazer)|tenho o prazer de|vale (?:ressaltar|destacar|lembrar)|é importante (?:ressaltar|destacar)|no mundo de hoje|em um mundo cada vez mais|mais do que nunca|i'm (?:thrilled|excited) to|in today's)/iu,
    dica: "Comece pelo que vem depois dessa frase.",
  },
  {
    regra: "pergunta_generica",
    pattern:
      /(?:^|[.!?\n]\s*)((?:e (?:você|vocês|aí)[,:]? ?)?(?:o que (?:você |vocês )?acha(?:m|ram)?(?: disso)?|concorda(?:m)?|faz sentido(?: para você)?|quem mais|e você|what do you think|agree|thoughts)\?)\s*(?:#[^\s#]+\s*)*$/iu,
    dica: "Pergunte algo que se responda em uma frase com a própria experiência, ou termine sem pergunta.",
  },
  {
    regra: "licao_no_fim",
    pattern:
      /(?<!\p{L})((?:isso|essa história|tudo isso) (?:mostra|prova|reforça|só reforça) (?:que|como|a|o)(?!\p{L})|(?:essa|esta) é a (?:verdadeira |real )?(?:força|magia|beleza)|fica a (?:lição|dica|reflexão)|no fim das contas|no final do dia)/iu,
    dica: "Corte: a história já mostrou.",
  },
  {
    regra: "conector_de_redacao",
    pattern: /(?:^|[.!?\n]\s*)(além disso|em resumo|em suma|por fim|dessa forma|nesse sentido|em conclusão)(?!\p{L})/iu,
    dica: "Tire ou troque por como a pessoa ligaria as duas ideias falando.",
  },
  {
    regra: "formatacao",
    pattern: /(\*\*[^*\n]+\*\*|^#{1,4} .+$)/mu,
    dica: "O LinkedIn mostra esses símbolos no texto. Tire.",
  },
];

const cut = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, SNIPPET);

/** O que está entre aspas é de outra pessoa ou está sendo citado: não se julga. */
const withoutQuotes = (text: string) => text.replace(/“[^”\n]*”|"[^"\n]*"|«[^»\n]*»/gu, " ");

const sentencesOf = (text: string) =>
  text
    .match(/[^.!?\n]+[.!?]*/gu)
    ?.map((s) => s.trim())
    .filter(Boolean) ?? [];
const wordsOf = (sentence: string) => sentence.match(/[\p{L}\p{N}]+/gu) ?? [];

/** Três frases seguidas que passam no critério; devolve o trecho. */
function runOfThree(sentences: string[], same: (a: string[], first: string[]) => boolean): string | null {
  for (let i = 0; i + MANY <= sentences.length; i++) {
    const group = sentences.slice(i, i + MANY).map(wordsOf);
    const [first = []] = group;
    if (first.length && group.every((words) => words.length > 0 && same(words, first)))
      return sentences.slice(i, i + MANY).join(" ");
  }
  return null;
}

/** U+200D fica: junta emojis. Espaço especial depois de número ("2 mil") é uso normal. */
const INVISIBLE = /[\u00AD\u200B\u200C\u2060\uFEFF]|(?<!\d)[\u00A0\u202F\u2009]/gu;

function countSigns(text: string): Sign[] {
  const signs: Sign[] = [];
  const add = (regra: SignRule, trecho: string, dica: string) => signs.push({ regra, trecho: cut(trecho), dica });
  const hidden = text.match(INVISIBLE)?.length ?? 0;
  if (hidden) add("caracteres_invisiveis", `${hidden} no texto`, "Reescreva o trecho sem copiar e colar.");
  const dash = /[^\n]{0,30}(?:—|\s–\s)[^\n]{0,30}/u.exec(text);
  if (dash) add("travessao", dash[0], "Use vírgula, dois-pontos ou parênteses.");
  const inflated = [...new Set((text.match(INFLATED) ?? []).map((w) => w.toLowerCase()))];
  if (inflated.length >= MANY) add("palavras_infladas", inflated.join(", "), "Troque por verbo e objeto concretos.");
  const triads = text.match(/[\p{L}-]+, [\p{L}-]+ (?:e|and) [\p{L}-]+/giu) ?? [];
  if (triads.length >= 2) add("trios", triads.join("; "), "Deixe só os itens que dizem algo diferente.");
  const bullets = text.match(/^\s*\p{Extended_Pictographic}.*$/gmu) ?? [];
  if (bullets.length >= MANY) add("emoji_como_marcador", bullets[0] ?? "", "Escreva em frases.");
  const tags = text.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  if (tags.length > MANY) add("hashtags_demais", tags.join(" "), "Até três, no fim.");
  return signs;
}

function rhythmSigns(text: string): Sign[] {
  const sentences = sentencesOf(text.replace(/#\S+/g, ""));
  const signs: Sign[] = [];
  const chopped = runOfThree(sentences, (words) => words.length <= FEW_WORDS);
  if (chopped) signs.push({ regra: "frases_picadas", trecho: cut(chopped), dica: "Junte em uma frase inteira." });
  const repeated = runOfThree(sentences, (words, first) => words[0]?.toLowerCase() === first[0]?.toLowerCase());
  if (repeated)
    signs.push({ regra: "comeco_repetido", trecho: cut(repeated), dica: "Junte duas delas ou comece de outro jeito." });
  return signs;
}

export function findSigns(text: string): Sign[] {
  const own = withoutQuotes(text);
  const found = PATTERNS.flatMap(({ regra, pattern, dica }) => {
    const match = pattern.exec(own);
    return match ? [{ regra, trecho: cut(match[1] ?? match[0]), dica }] : [];
  });
  return [...countSigns(own), ...found, ...rhythmSigns(own)];
}

/** Defeito ou afirmação sem prova não viram estilo por aparecerem num exemplo. */
const NEVER_STYLE: SignRule[] = ["caracteres_invisiveis", "formatacao", "autoridade_sem_fonte"];

/** O que a própria pessoa faz nos exemplos dela é estilo, não marca de IA. */
export function signsFor(text: string, examples: string[]) {
  const habits = new Set(examples.flatMap((example) => findSigns(example).map((sign) => sign.regra)));
  const isHabit = ({ regra }: Sign) => habits.has(regra) && !NEVER_STYLE.includes(regra);
  const signs = findSigns(text);
  return { sinais: signs.filter((s) => !isHabit(s)), jeitoDela: signs.filter(isHabit).map((s) => s.regra) };
}
