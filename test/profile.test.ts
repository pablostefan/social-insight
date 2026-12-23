import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { MAX_RULES, mergeProfile, missingFrom } from "../src/domain/profile";
import { connect, enableWrite, textOf } from "./client";
import { call, form, PABLO, stubOf, webLogin } from "./harness";

beforeEach(async () => {
  await runInDurableObject(stubOf(PABLO), async (_instance, state) => {
    await state.storage.deleteAll();
  });
});

const counter = () => {
  let n = 0;
  return { id: () => `i${++n}`, day: "2026-01-02" };
};

describe("mergeProfile", () => {
  it("muda só o que veio, limpa com null e não repete", () => {
    const id = counter();
    const first = mergeProfile(undefined, { sobre: " Dev mobile ", temas: ["IA", "ia ", "Carreira"] }, id);
    expect(first).toMatchObject({ sobre: "Dev mobile", temas: ["IA", "Carreira"], publico: null });
    const second = mergeProfile(first, { sobre: null, adicionar_regras: ["Frase curta", "frase  curta"] }, id);
    expect(second).toMatchObject({ sobre: null, temas: ["IA", "Carreira"], regras: [{ texto: "Frase curta" }] });
    expect(missingFrom(second)).toEqual(["sobre", "publico", "objetivo", "exemplos"]);
    expect(first.regras).toHaveLength(0);
  });

  it("recusa excesso, id que não existe e pedido vazio, mas troca com a lista cheia", () => {
    const id = counter();
    const rules = Array.from({ length: MAX_RULES }, (_, i) => `Regra ${i}`);
    const full = mergeProfile(undefined, { adicionar_regras: rules }, id);
    expect(() => mergeProfile(full, { adicionar_regras: ["Mais uma"] }, id)).toThrow("no máximo 20");
    expect(() => mergeProfile(full, { remover_regras: ["nada"] }, id)).toThrow("não existe");
    expect(() => mergeProfile(full, {}, id)).toThrow(RangeError);
    const swapped = mergeProfile(full, { remover_regras: ["i1"], adicionar_regras: ["Mais uma"] }, id);
    expect(swapped.regras).toHaveLength(MAX_RULES);
    expect(swapped.regras.at(-1)?.texto).toBe("Mais uma");
  });
});

describe("meu_perfil e atualizar_perfil", () => {
  const exemplo = `Abri o app e ele travou. ${"a".repeat(100)}`;

  it("um programa grava e o outro lê; o exemplo inteiro só vem a pedido", async () => {
    const claude = await connect();
    expect((await claude.run("meu_perfil")).structuredContent).toMatchObject({ perfil: { regras: [] } });
    await claude.run("atualizar_perfil", { publico: "Devs", adicionar_exemplos: [exemplo] });
    const codex = await connect();
    const short = await codex.run("meu_perfil");
    expect(short.structuredContent).toMatchObject({
      perfil: { publico: "Devs", exemplos: [{ inicio: exemplo.slice(0, 80) }] },
    });
    expect(textOf(short)).not.toContain(exemplo);
    expect(textOf(await codex.run("meu_perfil", { com_exemplos: true }))).toContain(exemplo);
  });

  it("devolve a recusa como texto e não muda nada", async () => {
    const { run } = await connect();
    await run("atualizar_perfil", { sobre: "Dev" });
    const out = await run("atualizar_perfil", { sobre: "Outra", remover_regras: ["x"] });
    expect(out.isError).toBe(true);
    expect(textOf(out)).toContain("meu_perfil");
    expect((await stubOf(PABLO).getProfile()).sobre).toBe("Dev");
  });

  it("entra na cópia baixada e some ao apagar", async () => {
    const { run } = await connect();
    await run("atualizar_perfil", { sobre: "Dev mobile", adicionar_exemplos: [exemplo] });
    const { session, csrf } = await webLogin();
    const copy = await (await call("/conexoes/dados/baixar", form({ csrf }, session))).json();
    expect(copy).toMatchObject({ perfil: { sobre: "Dev mobile", exemplos: [{ texto: exemplo }] } });
    await call("/conexoes/dados/apagar", form({ csrf, confirmo: "sim" }, session));
    expect((await stubOf(PABLO).getProfile()).sobre).toBeNull();
  });
});

it("ciclo inteiro: perfil, teste, rascunho, publicação, ficha, cópia e apagar", async () => {
  await enableWrite();
  const { run, prepare } = await connect();
  await run("atualizar_perfil", { sobre: "Oficina de bicicletas", adicionar_regras: ["Frase curta."] });
  await run("iniciar_teste", {
    caracteristica: "abertura",
    valor: "problema_real",
    objetivo: "conversa",
    hipotese: "Abrir com um problema traz comentários",
  });
  const ficha = { assunto: "oficina", abertura: "problema_real", final: "sem_chamada", confirmada: true };
  const rascunho = await prepare({ texto: "O pneu furou na chegada.", ficha });
  expect((await run("publicar_post", { rascunho })).isError).toBeFalsy();
  await run("estado_da_publicacao", { rascunho });
  expect((await run("acompanhar_teste")).structuredContent).toMatchObject({
    resultado: null,
    teste: { com: 1, sem: 0, proximoPost: "sem" },
  });
  const stub = stubOf(PABLO);
  expect(await stub.exportData()).toMatchObject({
    perfil: { sobre: "Oficina de bicicletas" },
    posts: [{ ficha: { ...ficha, formato: "texto" } }],
    testes: [{ valor: "problema_real" }],
  });
  await stub.eraseData();
  expect(await stub.exportData()).toMatchObject({
    posts: [],
    rascunhos: [],
    testes: [],
    decisoes: {},
    perfil: { regras: [] },
  });
});
