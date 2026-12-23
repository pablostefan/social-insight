import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { compareTraits, type Measured } from "../src/domain/comparison";
import { type Carded, type Experiment, outcomeOf, sidesOf } from "../src/domain/experiment";
import { connect, textOf } from "./client";
import { fake, PABLO, seen, stubOf } from "./harness";

const DAY = 86_400_000;
const START = Date.parse("2026-01-10T12:00:00Z");
const experiment: Experiment = {
  id: "t1",
  caracteristica: "final",
  valor: "convite",
  objetivo: "conversa",
  hipotese: "Convite traz mais comentários",
  origem: "seus_posts",
  inicio: START,
};
const urn = (n: number) => `urn:li:share:${7540128000000000100n + BigInt(n)}`;
const post = (n: number, has: boolean, time = START + n * DAY): Carded => ({
  urn: urn(n),
  publishedTime: time,
  traits: { final: has ? "convite" : "sem_chamada", confirmada: true },
});

beforeEach(async () => {
  await runInDurableObject(stubOf(PABLO), async (_instance, state) => {
    await state.storage.deleteAll();
  });
});

describe("lados do teste", () => {
  it("ignora o que saiu antes, alterna e para em quatro de cada lado", () => {
    expect(sidesOf(experiment, [post(1, true, START - DAY)])).toEqual({ com: [], sem: [], next: "com" });
    expect(sidesOf(experiment, [post(1, true)]).next).toBe("sem");
    expect(sidesOf(experiment, [post(1, true), post(2, false)]).next).toBe("com");
    expect(sidesOf(experiment, [post(1, false), post(2, true)]).next).toBe("sem");
    const many = [1, 2, 3, 4, 5, 6].map((n) => post(n, true));
    expect(sidesOf(experiment, many)).toMatchObject({ com: many.slice(0, 4), next: "sem" });
  });

  it("post só com a data do dia do início fica de fora", () => {
    const { publishedTime: _time, ...dated } = post(1, true);
    expect(sidesOf(experiment, [{ ...dated, publishedAt: "2026-01-10" }]).com).toHaveLength(0);
    expect(sidesOf(experiment, [{ ...dated, publishedAt: "2026-01-11" }]).com).toHaveLength(1);
  });
});

describe("resultado do teste", () => {
  it("exige 13 dos 16 duelos, para os dois lados", () => {
    expect(outcomeOf([5, 6, 7], [1, 2, 3, 4])).toBeNull();
    expect(outcomeOf([5, 6, 7, 8], [1, 2, 3, 4])).toEqual({ vitorias: 16, resultado: "favoravel" });
    expect(outcomeOf([1, 2, 3, 4], [5, 6, 7, 8])).toEqual({ vitorias: 0, resultado: "desfavoravel" });
    expect(outcomeOf([1, 6, 7, 8], [2, 3, 4, 5])).toEqual({ vitorias: 12, resultado: "inconclusivo" });
    expect(outcomeOf([3, 3, 3, 3], [3, 3, 3, 3])).toEqual({ vitorias: 8, resultado: "inconclusivo" });
  });

  it("a chance de favorável por sorte é a que dizemos: 7 em 70", () => {
    let favorable = 0;
    let total = 0;
    for (let mask = 0; mask < 256; mask++) {
      const ranks = [0, 1, 2, 3, 4, 5, 6, 7];
      const chosen = ranks.filter((r) => mask & (1 << r));
      if (chosen.length !== 4) continue;
      total++;
      const others = ranks.filter((r) => !chosen.includes(r));
      if (outcomeOf(chosen, others)?.resultado === "favoravel") favorable++;
    }
    expect([favorable, total]).toEqual([7, 70]);
  });

  it("só diz que tende a funcionar com seis posts, cinco acima e teste favorável", () => {
    const measured = (n: number, value: number, assunto: string): Measured => ({
      urn: urn(n),
      value,
      traits: { assunto, confirmada: true },
    });
    const posts = [
      ...[9, 9, 9, 9, 9, 1].map((v, n) => measured(n, v, "ia")),
      ...[2, 2, 2, 2, 2, 2, 2].map((v, n) => measured(n + 6, v, "x")),
    ];
    const status = (tests: Parameters<typeof compareTraits>[2]) =>
      compareTraits(posts, {}, tests).find((row) => row.valor === "ia")?.situacao;
    expect(status({})).toBe("pista");
    expect(status({ "assunto:ia": "inconclusivo" })).toBe("pista");
    expect(status({ "assunto:ia": "favoravel" })).toBe("tende_a_funcionar");
  });
});

describe("ferramentas de teste", () => {
  const input = {
    caracteristica: "final",
    valor: "convite",
    objetivo: "conversa",
    hipotese: "Convite traz comentários",
  };

  it("começa um por vez, orienta o próximo post e encerra com a decisão", async () => {
    const { run } = await connect();
    expect((await run("acompanhar_teste")).isError).toBe(true);
    const fonte = { titulo: "Estudo", url: "https://example.com/estudo", data: "2026-04-16" };
    const started = await run("iniciar_teste", { ...input, fonte });
    expect(started.structuredContent).toMatchObject({
      teste: { origem: "de_fora", com: 0, sem: 0, proximoPost: "com" },
    });
    expect((await run("iniciar_teste", input)).isError).toBe(true);
    expect((await run("meu_perfil")).structuredContent).toMatchObject({
      testeAtivo: { valor: "convite" },
      decisoes: { "final:convite": "testar" },
    });
    await run("encerrar_teste", { decisao: "nao_usar" });
    const after = (await run("meu_perfil")).structuredContent;
    expect(after).toMatchObject({ testeAtivo: null, decisoes: { "final:convite": "nao_usar" } });
    expect(await stubOf(PABLO).exportData()).toMatchObject({ testes: [{ decisao: "nao_usar", fonte }] });
    expect((await run("encerrar_teste", { decisao: null })).isError).toBe(true);
  });

  it("esconde os posts do teste em andamento e, encerrado, mostra a tendência com os posts fixados", async () => {
    const stub = stubOf(PABLO);
    await stub.startExperiment({ ...experiment, objetivo: "perfil" });
    for (let n = 1; n <= 12; n++) {
      await stub.savePost(post(n, n % 2 === 1));
      fake.views[urn(n)] = n % 2 === 1 ? 20 : 5;
    }
    const { run } = await connect();
    const list = async () => (await run("o_que_funciona", { objetivo: "perfil" })).structuredContent;
    expect(await list()).toMatchObject({ postsComparados: 4, linhas: [], deFora: { emTeste: 8 } });
    await run("encerrar_teste", { decisao: "usar" });
    const row = { valor: "convite", posts: 6, teste: "favoravel", situacao: "tende_a_funcionar", decisao: "usar" };
    expect((await list())?.linhas).toContainEqual(expect.objectContaining(row));
    // corrigir a ficha depois não muda o resultado do teste
    await stub.savePost({ ...post(1, true), traits: { final: "convite", confirmada: false } });
    expect((await list())?.linhas).toContainEqual(expect.objectContaining({ valor: "convite", teste: "favoravel" }));
    // tirar um post do teste não põe outro no lugar
    await stub.removePost(urn(1));
    expect((await list())?.linhas).toContainEqual(expect.objectContaining({ valor: "convite", teste: null }));
  });

  it("o resultado de um teste antigo não some quando chegam muitos posts novos", async () => {
    const stub = stubOf(PABLO);
    await stub.startExperiment({ ...experiment, objetivo: "perfil" });
    for (let n = 1; n <= 8; n++) {
      await stub.savePost(post(n, n % 2 === 1));
      fake.views[urn(n)] = n % 2 === 1 ? 20 : 5;
    }
    await stub.endExperiment("usar");
    for (let n = 9; n <= 50; n++) await stub.savePost(post(n, n % 2 === 1));
    const { run } = await connect();
    const list = (await run("o_que_funciona", { objetivo: "perfil" })).structuredContent;
    expect(list).toMatchObject({
      postsComparados: 40,
      deFora: { alemDoLimite: 10, naoLidos: 0, testesSemResultado: [] },
    });
    expect(list?.linhas).toContainEqual(expect.objectContaining({ valor: "convite", teste: "favoravel" }));
  });

  it("limite de decisões e de posts volta como recusa, e o teste não começa pela metade", async () => {
    await runInDurableObject(stubOf(PABLO), async (_instance, state) => {
      const full = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`assunto:a${i}`, "usar"]));
      await state.storage.put("decisions", full);
      const posts = Array.from({ length: 500 }, (_, i) => [`post:${urn(1000 + i)}`, { urn: urn(1000 + i) }] as const);
      for (let i = 0; i < posts.length; i += 100) await state.storage.put(Object.fromEntries(posts.slice(i, i + 100)));
    });
    const { run } = await connect();
    expect(textOf(await run("iniciar_teste", input))).toContain("Apague alguma");
    expect(await stubOf(PABLO).listExperiments()).toEqual([]);
    expect(textOf(await run("salvar_post", { post: urn(1) }))).toContain("Remova algum");
  });

  it("recusa valor inventado e fonte sem https", async () => {
    const { run } = await connect();
    expect((await run("iniciar_teste", { ...input, valor: "inventado" })).isError).toBe(true);
    const fonte = { titulo: "Estudo", url: "http://example.com", data: "2026-04-16" };
    expect((await run("iniciar_teste", { ...input, fonte })).isError).toBe(true);
    expect(await stubOf(PABLO).listExperiments()).toEqual([]);
  });

  it("só lê os números quando os oito posts têm idade", async () => {
    const stub = stubOf(PABLO);
    await stub.startExperiment({ ...experiment, objetivo: "perfil" });
    for (let n = 1; n <= 7; n++) await stub.savePost(post(n, n % 2 === 1));
    const { run } = await connect();
    const reads = () => seen.filter((r) => r.url.includes("platformPostId")).length;
    const missing = (await run("acompanhar_teste")).structuredContent;
    expect(missing).toMatchObject({ resultado: null, teste: { com: 4, sem: 3, proximoPost: "sem" } });
    await stub.savePost(post(8, false, Date.now() - DAY));
    expect((await run("acompanhar_teste")).structuredContent).toMatchObject({ resultado: null });
    expect(reads()).toBe(0);
    await stub.savePost(post(8, false));
    const done = (await run("acompanhar_teste")).structuredContent;
    expect(done).toMatchObject({ vitorias: 8, resultado: "inconclusivo", numeros: { com: [4, 4, 4, 4] } });
    expect(reads()).toBe(8);
  });
});
