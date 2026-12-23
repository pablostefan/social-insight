import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { addCorrection, type Correction, closeCorrection, MAX_CORRECTIONS } from "../src/domain/corrections";
import { MAX_APPROVED } from "../src/domain/examples";
import { connect, enableWrite, textOf } from "./client";
import { PABLO, stubOf } from "./harness";

beforeEach(async () => {
  await runInDurableObject(stubOf(PABLO), async (_instance, state) => {
    await state.storage.deleteAll();
  });
});

type Example = { id: string; tipo: string; texto?: string; situacao: string };
const examplesOf = (result: { structuredContent?: Record<string, unknown> }) =>
  (result.structuredContent as { perfil: { exemplos: Example[] } }).perfil.exemplos;

describe("exemplos por tipo", () => {
  const approved = (n: number, tipo = "post") => ({
    texto: `Texto ${tipo} ${n}`,
    tipo,
    situacao: "aprovado",
    origem: "aprovado_sem_mudanca",
  });

  it("o perfil gravado antes dos tipos continua valendo para qualquer texto", async () => {
    await runInDurableObject(stubOf(PABLO), async (_instance, state) => {
      const exemplos = [1, 2, 3, 4, 5].map((n) => ({ id: `e${n}`, texto: `Antigo ${n}` }));
      const old = { sobre: "Dev", publico: null, objetivo: null, temas: [], evitar: [], regras: [], exemplos };
      await state.storage.put("profile", old);
    });
    const { run } = await connect();
    const read = examplesOf(await run("meu_perfil", { tipo: "resposta", com_exemplos: true }));
    expect(read).toHaveLength(5);
    expect(read[0]).toMatchObject({ tipo: "outro", situacao: "aprovado", origem: "escrito_pela_pessoa" });
    expect((await run("atualizar_perfil", { adicionar_exemplos: [approved(1)] })).isError).toBeFalsy();
    expect(textOf(await run("atualizar_perfil", { adicionar_exemplos: ["Mais um antigo"] }))).toContain("no máximo");
  });

  it("limita por tipo e situação, filtra por tipo e exige o motivo do recusado", async () => {
    const { run } = await connect();
    const full = Array.from({ length: MAX_APPROVED }, (_, n) => approved(n));
    await run("atualizar_perfil", { adicionar_exemplos: full });
    expect(textOf(await run("atualizar_perfil", { adicionar_exemplos: [approved(9)] }))).toContain("post, aprovado");
    const refused = { texto: "Obrigado pelo carinho!", tipo: "resposta", situacao: "recusado" };
    expect(textOf(await run("atualizar_perfil", { adicionar_exemplos: [refused] }))).toContain("motivo");
    await run("atualizar_perfil", { adicionar_exemplos: [{ ...refused, motivo: "Genérico" }] });
    expect(examplesOf(await run("meu_perfil", { tipo: "resposta" }))).toMatchObject([{ motivo: "Genérico" }]);
    expect(examplesOf(await run("meu_perfil"))).toHaveLength(MAX_APPROVED + 1);
  });

  it("aprovado sem origem e texto repetido com outro tipo são recusados com aviso", async () => {
    const { run } = await connect();
    const { origem: _origin, ...semOrigem } = approved(1);
    expect(textOf(await run("atualizar_perfil", { adicionar_exemplos: [semOrigem] }))).toContain("origem");
    const first = examplesOf(await run("atualizar_perfil", { adicionar_exemplos: [approved(1)] }));
    const other = { ...approved(1), tipo: "comentario" };
    expect(textOf(await run("atualizar_perfil", { adicionar_exemplos: [other] }))).toContain("remover_exemplos");
    const swap = { adicionar_exemplos: [other], remover_exemplos: [first[0]?.id] };
    expect(examplesOf(await run("atualizar_perfil", swap))).toMatchObject([{ tipo: "comentario" }]);
  });

  it("rascunho de IA aprovado não libera marca de IA", async () => {
    const { run } = await connect();
    const texto = "Saí cedo — milagre.";
    const signs = async () => (await run("revisar_texto", { texto: "Cheguei tarde — de novo." })).structuredContent;
    await run("atualizar_perfil", { adicionar_exemplos: [{ ...approved(1), texto }] });
    expect(await signs()).toMatchObject({ sinais: [{ regra: "travessao" }], jeitoDela: [] });
    await run("atualizar_perfil", { adicionar_exemplos: ["Voltei tarde — como sempre."] });
    expect(await signs()).toMatchObject({ sinais: [], jeitoDela: ["travessao"] });
  });
});

describe("registro de correções", () => {
  const nova = { tipo: "post", motivo: "estilo", preferencia: "Terminar sem pergunta" };
  const idOf = (result: { structuredContent?: Record<string, unknown> }) =>
    (result.structuredContent as { correcao: Correction }).correcao.id;

  it("na segunda vez fica pronta, e vira regra no lugar da antiga", async () => {
    const { run } = await connect();
    await run("atualizar_perfil", { adicionar_regras: ["Terminar com pergunta"] });
    const [old] = (await stubOf(PABLO).getProfile()).regras;
    const first = await run("registrar_correcao", { nova: { ...nova, antes: "O que acham?", depois: "" } });
    expect(first.structuredContent).toMatchObject({ correcao: { vezes: 1, prontaParaRegra: false } });
    expect((await run("meu_perfil")).structuredContent).toMatchObject({ correcoesProntas: 0 });
    const correcao = idOf(first);
    await run("registrar_correcao", { repete: correcao });
    expect((await run("meu_perfil")).structuredContent).toMatchObject({ correcoesProntas: 1 });

    const wrong = await run("resolver_correcao", { correcao, regra: "Terminar no fato", substitui: "nada" });
    expect(wrong.isError).toBe(true);
    expect((await run("minhas_correcoes")).structuredContent).toMatchObject({ correcoes: [{ vezes: 2 }] });

    await run("resolver_correcao", { correcao, regra: "Terminar no fato", substitui: old?.id });
    const { regras } = await stubOf(PABLO).getProfile();
    expect(regras).toMatchObject([{ texto: "Terminar no fato", data: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) }]);
    expect((await run("minhas_correcoes")).structuredContent).toEqual({ correcoes: [] });
    const all = textOf(await run("minhas_correcoes", { todas: true }));
    expect(all).toContain("promovida");
    expect(all).not.toContain("O que acham?");
  });

  it("a mesma frase soma, trecho de resposta é recusado e descartar não mexe no perfil", async () => {
    const { run } = await connect();
    await run("registrar_correcao", { nova });
    const again = await run("registrar_correcao", { nova: { ...nova, preferencia: "terminar  sem pergunta" } });
    expect(again.structuredContent).toMatchObject({ correcao: { vezes: 2 } });
    const reply = { ...nova, tipo: "resposta", antes: "Obrigado, Fulana!" };
    expect(textOf(await run("registrar_correcao", { nova: reply }))).toContain("outra pessoa");
    expect((await run("registrar_correcao", {})).isError).toBe(true);
    expect((await run("registrar_correcao", { nova, repete: "x" })).isError).toBe(true);
    await run("resolver_correcao", { correcao: idOf(again) });
    expect((await stubOf(PABLO).getProfile()).regras).toEqual([]);
    expect((await run("resolver_correcao", { correcao: idOf(again) })).isError).toBe(true);
  });

  it("cheio, tira primeiro o que já foi resolvido", () => {
    let list: Correction[] = [];
    for (let n = 0; n < MAX_CORRECTIONS; n++)
      list = addCorrection(list, { ...nova, preferencia: `Preferência ${n}` } as never, `c${n}`, "2026-01-02").list;
    list = closeCorrection(list, "c5", "descartada");
    const add = (id: string) => addCorrection(list, { ...nova, preferencia: id } as never, id, "2026-01-03").list;
    list = add("nova-1");
    expect(list.map((c) => c.id)).not.toContain("c5");
    list = add("nova-2");
    expect(list).toHaveLength(MAX_CORRECTIONS);
    expect(list[0]?.id).toBe("c1");
  });

  it("entra na cópia dos dados e some ao apagar", async () => {
    const { run } = await connect();
    await run("registrar_correcao", { nova });
    expect(await stubOf(PABLO).exportData()).toMatchObject({ correcoes: [{ preferencia: nova.preferencia }] });
    await stubOf(PABLO).eraseData();
    expect(await stubOf(PABLO).exportData()).toMatchObject({ correcoes: [] });
  });
});

it("exporta o perfil em Markdown, sempre igual", async () => {
  const { run } = await connect();
  const recusado = { texto: "Linha um\n\nLinha dois", tipo: "post", situacao: "recusado", motivo: "Parece anúncio" };
  await run("atualizar_perfil", {
    sobre: "Oficina",
    adicionar_regras: ["Frase curta"],
    adicionar_exemplos: [recusado],
  });
  const read = async () => (await run("exportar_perfil")).structuredContent?.markdown as string;
  const markdown = await read();
  expect(markdown).toContain("## Sobre\n\nOficina");
  expect(markdown).toMatch(/- Frase curta \(\d{4}-\d\d-\d\d\)/);
  expect(markdown).toContain("Recusado: Parece anúncio");
  expect(markdown).toContain("> Linha um\n>\n> Linha dois");
  expect(markdown).not.toContain("## Temas");
  expect(await read()).toBe(markdown);
});

it("publicar diz por onde veio a aprovação", async () => {
  await enableWrite();
  const { run, prepare } = await connect();
  const done = await run("publicar_post", { rascunho: await prepare({ texto: "Oi" }) });
  expect(done.structuredContent).toMatchObject({ aprovadoPor: "formulario" });
});
