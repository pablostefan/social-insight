import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { findSigns, signsFor } from "../src/domain/ai-signs";
import { connect } from "./client";
import { PABLO, stubOf } from "./harness";

beforeEach(async () => {
  await runInDurableObject(stubOf(PABLO), async (_instance, state) => {
    await state.storage.deleteAll();
  });
});

const rules = (text: string) => findSigns(text).map((sign) => sign.regra);

describe("marcas de IA", () => {
  it.each([
    ["Não é só uma planilha, é uma nova forma de trabalhar.", "nao_e_x_e_y"],
    ["Troquei o fornecedor. O resultado? Metade do prazo.", "ponte_de_suspense"],
    ["Não faltava qualidade. Faltava mostrar o que foi feito.", "nao_e_x_e_y"],
    ["Esqueci o horário. Resultado: 23 mensagens.", "ponte_de_suspense"],
    ["Ela sorriu. Isso mostra a força do time.", "licao_no_fim"],
    ["Troquei a peça. Além disso, limpei a corrente.", "conector_de_redacao"],
    ["Confesso que demorei a entender.", "sinceridade_anunciada"],
    ["Estudos mostram que reuniões cansam.", "autoridade_sem_fonte"],
    ["Hoje quero falar sobre estoque.", "anuncio"],
    ["Mudei a rota de entrega. O que vocês acham?", "pergunta_generica"],
    ["Mudei a rota de entrega. Concorda? #logistica", "pergunta_generica"],
    ["A entrega atrasou — de novo.", "travessao"],
    ["Uma jornada para potencializar um ecossistema.", "palavras_infladas"],
    ["Mais foco, ritmo e clareza. Menos ruído, pressa e retrabalho.", "trios"],
    ["Simples. Direto. Funciona.", "frases_picadas"],
    ["Eu liguei cedo. Eu esperei na fila. Eu voltei sem resposta.", "comeco_repetido"],
    ["O prazo **caiu** pela metade.", "formatacao"],
    ["Oi\u200B, tudo certo por aqui.", "caracteres_invisiveis"],
    ["🚀 Rápido\n✅ Seguro\n💡 Novo", "emoji_como_marcador"],
    ["Fim do mês. #a1 #b2 #c3 #d4", "hashtags_demais"],
  ])("%s", (text, rule) => expect(rules(text)).toContain(rule));

  it("não acusa texto comum, correção real, citação nem emoji composto", () => {
    const plain =
      "Na terça o caminhão chegou com 40 caixas a menos. Liguei para o depósito e descobri que a nota " +
      "tinha sido impressa duas vezes. Agora a conferência é feita na doca. Você confere na doca ou no estoque?";
    expect(findSigns(plain)).toEqual([]);
    expect(rules("Perdemos a chave. A cópia de segurança estava intacta.")).toEqual([]);
    expect(rules('Ele disse: "não é só preço, é confiança". Anotei.')).toEqual([]);
    expect(rules("Foi o dia da equipe 👩‍🔧 inteira.")).toEqual([]);
    expect(rules("É fundamental conferir a nota.")).toEqual([]);
    expect(rules("Isso não é novidade. Foi assim em 2020.")).toEqual([]);
    expect(rules("Entreguei 2\u00A0mil peças.")).toEqual([]);
  });

  it("poupa o jeito da pessoa, menos defeito", () => {
    const examples = ["Cheguei tarde — como sempre."];
    expect(signsFor("Saí cedo — milagre.", examples)).toEqual({ sinais: [], jeitoDela: ["travessao"] });
    expect(signsFor("**Oi**", ["**Olá**"]).sinais).toHaveLength(1);
    expect(signsFor("Estudos mostram isso.", ["Pesquisas indicam aquilo."]).sinais).toHaveLength(1);
  });

  it("a ferramenta usa os exemplos do perfil, e preparar_post repete o aviso", async () => {
    const { run } = await connect();
    const texto = "Saí cedo do trabalho hoje — milagre. O resultado? Fiquei uma hora parado no trânsito.";
    const before = (await run("revisar_texto", { texto })).structuredContent as { sinais: unknown[] };
    expect(before.sinais).toHaveLength(2);
    await run("atualizar_perfil", { adicionar_exemplos: ["Cheguei tarde — como sempre."] });
    expect((await run("revisar_texto", { texto })).structuredContent).toMatchObject({ jeitoDela: ["travessao"] });
    expect((await run("preparar_post", { texto })).structuredContent).toMatchObject({
      marcasDeIa: [{ regra: "ponte_de_suspense" }],
    });
  });

  it("não trava com texto longo e repetitivo", () => {
    const start = Date.now();
    for (const piece of ["não é ", "a, b e ", "— ", "Oi. ", "# ", "é com ", "**a"])
      findSigns(piece.repeat(3000).slice(0, 3000));
    findSigns(`Faz sentido? ${"#ia".repeat(900)} fim`);
    findSigns(`Faz sentido? ${"#ia ".repeat(700)} fim`);
    findSigns("não abcd ".repeat(330));
    expect(Date.now() - start).toBeLessThan(500);
  });
});
