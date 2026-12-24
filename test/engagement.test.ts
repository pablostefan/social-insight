import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { connect, enableComments, enableWrite, type Result, textOf } from "./client";
import { COMPANY_MENTION, publishing, URN } from "./fake-zernio-publish";
import { PABLO, stubOf } from "./harness";

const vars = env as unknown as Env;
const data = <T>(result: Result) => result.structuredContent as T;

beforeEach(async () => {
  await runInDurableObject(stubOf(PABLO), async (_instance, state) => {
    await state.storage.deleteAll();
  });
  publishing.reset();
  await enableWrite();
  await enableComments();
  vars.APROVACAO_NO_CHAT = "sim";
});
afterEach(() => {
  delete vars.APROVACAO_NO_CHAT;
});

async function chat() {
  const client = await connect(null);
  const approve = async (name: string, args: Record<string, unknown>) => {
    const asked = await client.run(name, { ...args, aprovacao_no_chat: "pedir" });
    if (asked.isError) return { asked, done: asked };
    const { codigo } = data<{ codigo: string }>(asked);
    return { asked, done: await client.run(name, { ...args, aprovacao_no_chat: codigo }) };
  };
  return { ...client, approve };
}

describe("Page", () => {
  it("lê métricas, público e reações pela conta da Page, sem trocar a conta do perfil", async () => {
    const { run } = await chat();
    expect(textOf(await run("metricas_da_pagina", { pagina: "555" }))).toContain("crie outro perfil");
    publishing.pageAccount = true;
    expect((await run("metricas_da_pagina", { pagina: "555" })).isError).toBeUndefined();
    expect((await run("publico_da_pagina", { pagina: "555" })).isError).toBeUndefined();
    const reactions = await run("ver_reacoes", { pagina: "555", post: URN });
    expect(data(reactions)).toMatchObject({ reacoes: [{ nome: "Ana¦x" }] });
    const prepared = await run("preparar_post", { texto: "Oi" });
    expect(data(prepared)).toMatchObject({ rascunho: { conta: "Conta de Teste" } });
    const company = await run("seguidores_de_empresa", { empresa: "9" });
    expect(data(company)).toMatchObject({ seguidores: null });
  });
});

describe("curtir e apagar comentário", () => {
  it("só age depois da aprovação", async () => {
    const { approve, run } = await chat();
    await run("curtir", { post: URN });
    await run("apagar_comentario", { post: URN, comentario: "c1" });
    expect(publishing.actions).toHaveLength(0);
    await approve("curtir", { post: URN, reacao: "PRAISE" });
    await approve("curtir", { post: URN, comentario: "c1", desfazer: true });
    await approve("apagar_comentario", { post: URN, comentario: "c1" });
    await approve("comentar", { post: URN, texto: "Oi", responder_a: "c1", mencionar_autor: true });
    expect(publishing.actions.map((a) => [a.name, a.body])).toEqual([
      ["POST like", { reactionType: "PRAISE" }],
      ["PATCH comment", { liked: false }],
      ["DELETE comment", {}],
      ["comment", { text: "Oi", mentionAuthor: true }],
    ]);
  });
});

describe("resposta automática", () => {
  const args = { post: URN, palavras: ["guia"], resposta: "Está no link do perfil" };

  it("só liga com aprovação, avisa que responde sozinha, pausa sem aprovação e apaga", async () => {
    const { approve, run } = await chat();
    await run("criar_resposta_automatica", args);
    expect(publishing.automations).toHaveLength(0);
    const { asked } = await approve("criar_resposta_automatica", args);
    expect(data<{ previa: string }>(asked).previa).toContain("RESPONDE SOZINHA");
    await run("pausar_resposta_automatica", { id: "auto-1" });
    expect(data(await run("listar_respostas_automaticas"))).toMatchObject({ respostas: [{ ligada: false }] });
    await approve("alterar_resposta_automatica", { id: "auto-1", resposta: "Outro texto" });
    expect(data(await run("listar_respostas_automaticas"))).toMatchObject({
      respostas: [{ ligada: true, resposta: "Outro texto", palavras: ["guia"] }],
    });
    await approve("apagar_resposta_automatica", { id: "auto-1" });
    expect(publishing.automations).toHaveLength(0);
  });

  it("muda só as palavras sem mexer no texto, e não religa automação de outro formato", async () => {
    const { approve, run } = await chat();
    const text = 'Linha 1\n"Linha 2" | fim';
    await approve("criar_resposta_automatica", { ...args, resposta: text });
    await approve("alterar_resposta_automatica", { id: "auto-1", palavras: ["link"] });
    expect(JSON.stringify(publishing.automations[0]?.graph)).toContain(JSON.stringify(text));
    Object.assign(publishing.automations[0] as object, { orTriggers: [{ type: "dm.keyword" }] });
    expect(textOf(await run("alterar_resposta_automatica", { id: "auto-1" }))).toContain("não foi criada aqui");
  });

  it("marca por link, mostra o nome na prévia e mantém a marcação ao religar", async () => {
    const { approve, run } = await chat();
    const resposta = "Veja @[https://www.linkedin.com/company/marca/]";
    const { asked } = await approve("criar_resposta_automatica", { ...args, resposta });
    expect(data<{ previa: string }>(asked).previa).toContain("Veja @Marca®");
    const sent = JSON.stringify(`Veja ${COMPANY_MENTION}`);
    expect(JSON.stringify(publishing.automations[0]?.graph)).toContain(sent);
    await run("pausar_resposta_automatica", { id: "auto-1" });
    const again = await approve("alterar_resposta_automatica", { id: "auto-1" });
    expect(data<{ previa: string }>(again.asked).previa).toContain("Veja @Marca®");
    expect(JSON.stringify(publishing.automations[0]?.graph)).toContain(sent);
  });

  it("marca página de escola ou vitrine, avisando que não foi testada", async () => {
    const { approve } = await chat();
    for (const kind of ["school", "showcase"]) {
      const texto = `Oi @[https://www.linkedin.com/${kind}/marca/]`;
      const { asked } = await approve("comentar", { post: URN, texto });
      expect(data<{ previa: string }>(asked).previa).toContain("escola ou vitrine");
    }
  });

  it("não passa de três ligadas", async () => {
    const { run } = await chat();
    publishing.automations = [1, 2, 3].map((n) => ({
      id: `a${n}`,
      status: "active",
      trigger: { accountId: "conta-1" },
    }));
    expect(textOf(await run("criar_resposta_automatica", args))).toContain("Já há 3");
  });
});
