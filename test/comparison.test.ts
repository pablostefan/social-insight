import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { READS_PER_HOUR } from "../src/connections";
import { compareTraits, type Measured, median, neverUsed } from "../src/domain/comparison";
import { connect } from "./client";
import { fake, PABLO, seen, stubOf } from "./harness";

beforeEach(async () => {
  await runInDurableObject(stubOf(PABLO), async (_instance, state) => {
    await state.storage.deleteAll();
  });
});

const post = (n: number, value: number, assunto: string, final?: "convite"): Measured => ({
  urn: `u${n}`,
  value,
  traits: { assunto, final, confirmada: true },
});

describe("compareTraits", () => {
  it("bate com a conta feita à mão", () => {
    expect(median([900, 1500, 2000])).toBe(1500);
    // com 7 posts, a mediana dos outros é sempre 1.000: 1,5x o normal, puxado por 3/(3+4)
    const base = [1, 2, 3, 4].map((n) => post(n, 1000, "outro"));
    const rows = compareTraits([...base, post(5, 1500, "ia"), post(6, 2000, "ia"), post(7, 900, "ia")], {
      "assunto:ia": "testar",
    });
    expect(rows.find((r) => r.valor === "ia")).toEqual({
      caracteristica: "assunto",
      valor: "ia",
      posts: 3,
      acimaDoNormal: 2,
      estimativaPorCento: 21,
      situacao: "pista",
      sempreJuntoDe: [],
      decisao: "testar",
      teste: null,
    });
  });

  it("não estima com poucos posts nem com normal zero, e avisa o que anda junto", () => {
    const few = [post(1, 10, "a"), post(2, 10, "a"), post(3, 10, "a"), post(4, 90, "b", "convite")];
    expect(compareTraits(few, {})).toEqual([]);
    const five = compareTraits([...few, post(5, 80, "b", "convite")], {});
    expect(five.find((r) => r.valor === "b")).toMatchObject({
      situacao: "ideia",
      estimativaPorCento: null,
      sempreJuntoDe: ["final:convite"],
    });
    const zeros = compareTraits(
      [1, 2, 3, 4, 5].map((n) => post(n, n === 5 ? 3 : 0, "a")),
      {},
    );
    expect(zeros[0]).toMatchObject({ posts: 5, acimaDoNormal: 1, estimativaPorCento: null });
  });

  it("não compara consigo mesma a característica que está em todos os posts", () => {
    const rows = compareTraits(
      [1, 1, 1, 3, 3, 3].map((value, n) => post(n, value, "a")),
      {},
    );
    expect(rows[0]).toMatchObject({ situacao: "sem_comparacao", estimativaPorCento: null });
  });

  it("lista o que nunca foi usado", () => {
    const { final, abertura } = neverUsed([{ final: "convite", confirmada: true }]);
    expect(final).not.toContain("convite");
    expect(abertura).toContain("problema_real");
    expect(abertura).not.toContain("outra");
  });
});

describe("o_que_funciona e decidir_caracteristica", () => {
  const urn = (n: number) => `urn:li:share:754012800000000010${n}`;
  const old = (n: number, confirmada = true) =>
    stubOf(PABLO).savePost({
      urn: urn(n),
      nickname: `p${n}`,
      publishedAt: "2026-01-10",
      traits: { assunto: "ia", confirmada },
    });

  it("lê só posts confirmados e com 28 dias, e o que o Zernio não acha fica de fora", async () => {
    for (const n of [1, 2, 3, 4, 5, 6]) await old(n);
    await old(7, false);
    await stubOf(PABLO).savePost({ urn: urn(8), publishedAt: "2099-01-01", traits: { confirmada: true } });
    fake.missingPost = urn(6);
    const { run } = await connect();
    const out = (await run("o_que_funciona", { objetivo: "alcance" })).structuredContent;
    expect(out).toMatchObject({
      postsComparados: 5,
      linhas: [{ valor: "ia", posts: 5, estimativaPorCento: null, situacao: "sem_comparacao" }],
      deFora: { semFichaConfirmada: 1, comMenosDe28Dias: 1, semNumeros: ["p6"] },
    });
    expect(seen.filter((r) => r.url.includes("platformPostId"))).toHaveLength(6);
  });

  it("sem posts não gasta leitura, e outro erro do Zernio aparece", async () => {
    const { run } = await connect();
    const empty = (await run("o_que_funciona", { objetivo: "perfil" })).structuredContent;
    expect(empty).toMatchObject({ postsComparados: 0, linhas: [] });
    expect(seen.some((r) => r.url.includes("/v2/metrics"))).toBe(false);
    await old(1);
    fake.zernioFails = true;
    expect((await run("o_que_funciona", { objetivo: "perfil" })).isError).toBe(true);
  });

  it("no limite de leituras, devolve o que já leu e diz que parou", async () => {
    for (const n of [1, 2, 3, 4, 5, 6]) await old(n);
    const { run } = await connect();
    await runInDurableObject(stubOf(PABLO), async (_instance, state) => {
      await state.storage.put("reads", Array(READS_PER_HOUR - 5).fill(Date.now()));
    });
    const out = (await run("o_que_funciona", { objetivo: "alcance" })).structuredContent as {
      postsComparados: number;
      deFora: { naoLidos: number };
    };
    expect(out).toHaveProperty("leituraInterrompida");
    expect(out.postsComparados).toBeGreaterThan(0);
    expect(out.postsComparados + out.deFora.naoLidos).toBe(6);
  });

  it("guarda a decisão da pessoa, mostra no perfil e recusa valor inventado", async () => {
    const { run } = await connect();
    const decide = (caracteristica: string, valor: string, decisao: string | null) =>
      run("decidir_caracteristica", { caracteristica, valor, decisao });
    await decide("assunto", " IA ", "usar");
    expect((await decide("abertura", "inventada", "usar")).isError).toBe(true);
    expect((await run("meu_perfil")).structuredContent).toMatchObject({ decisoes: { "assunto:ia": "usar" } });
    expect(await stubOf(PABLO).exportData()).toMatchObject({ decisoes: { "assunto:ia": "usar" } });
    await decide("assunto", "ia", null);
    expect(await stubOf(PABLO).getDecisions()).toEqual({});
  });
});
