import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { localTime } from "../src/domain/schedule";
import type { Env } from "../src/env";
import { connect, enableWrite, type Result, textOf } from "./client";
import { publishing } from "./fake-zernio-publish";
import { PABLO, stubOf } from "./harness";

const vars = env as unknown as Env;
const noon = (days: number) => `${localTime(Date.now() + days * 86_400_000).slice(0, 10)}T12:00`;
const codeOf = (result: Result) => (result.structuredContent as { codigo: string }).codigo;

beforeEach(async () => {
  await runInDurableObject(stubOf(PABLO), async (_instance, state) => {
    await state.storage.deleteAll();
  });
  await enableWrite();
  vars.APROVACAO_NO_CHAT = "sim";
});
afterEach(() => {
  delete vars.APROVACAO_NO_CHAT;
  vi.useRealTimers();
});

async function setup(extra: Record<string, unknown> = {}) {
  const client = await connect(null);
  const id = await client.prepare({ texto: "Pelo chat", agendar_para: noon(2), ...extra });
  const publish = (aprovacao_no_chat?: string) => client.run("publicar_post", { rascunho: id, aprovacao_no_chat });
  return { ...client, id, publish };
}

describe("aprovação pelo chat", () => {
  it("desligada por padrão: nem pede código nem cancela sem formulário", async () => {
    const { run, id, publish } = await setup();
    delete vars.APROVACAO_NO_CHAT;
    expect(textOf(await publish("pedir"))).toContain("desligada");
    expect(textOf(await publish("12345678"))).toContain("desligada");
    expect((await publish()).isError).toBe(true);
    expect(publishing.attempts).toHaveLength(0);
    vars.APROVACAO_NO_CHAT = "sim";
    await publish(codeOf(await publish("pedir")));
    delete vars.APROVACAO_NO_CHAT;
    expect((await run("cancelar_agendamento", { rascunho: id, sem_formulario: true })).isError).toBe(true);
    expect(publishing.deleted).toHaveLength(0);
  });

  it("mostra a prévia, agenda com o código uma única vez", async () => {
    const { id, publish } = await setup();
    const asked = await publish("pedir");
    expect(asked.structuredContent).toMatchObject({ publicado: false, previa: expect.stringContaining("Pelo chat") });
    expect(publishing.attempts).toHaveLength(0);
    const code = codeOf(asked);
    expect((await publish("errado")).isError).toBe(true);
    expect((await publish(code)).structuredContent).toMatchObject({ status: "agendado" });
    await stubOf(PABLO).updateDraft(id, { status: "pendente", postId: undefined, sentAt: undefined });
    expect((await publish(code)).isError).toBe(true);
    expect(publishing.attempts).toHaveLength(1);
  });

  it("recusa se o texto mudou, se venceu ou se o código é de outro rascunho", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const first = await setup();
    const code = codeOf(await first.publish("pedir"));
    const other = await setup();
    expect((await other.publish(code)).isError).toBe(true);
    await stubOf(PABLO).updateDraft(first.id, { text: "Trocado" });
    expect((await first.publish(code)).isError).toBe(true);
    const fresh = codeOf(await other.publish("pedir"));
    vi.setSystemTime(Date.now() + 31 * 60_000);
    expect((await other.publish(fresh)).isError).toBe(true);
    expect(publishing.attempts).toHaveLength(0);
  });

  it("altera só com o código do texto mostrado e cancela quando pedido", async () => {
    const { run, id, publish } = await setup();
    await publish(codeOf(await publish("pedir")));
    publishing.legStatus = "scheduled";
    const change = (texto: string, aprovacao_no_chat: string) =>
      run("alterar_agendamento", { rascunho: id, texto, aprovacao_no_chat });
    const code = codeOf(await change("Novo", "pedir"));
    expect((await change("Outro", code)).isError).toBe(true);
    expect(publishing.updates).toHaveLength(0);
    expect((await change("Novo", code)).structuredContent).toMatchObject({ aprovadoPor: "chat" });
    expect(publishing.updates[0]?.body.content).toBe("Novo");
    const out = await run("cancelar_agendamento", { rascunho: id, sem_formulario: true });
    expect(out.structuredContent).toMatchObject({ status: "cancelado", aprovadoPor: "chat" });
  });
});

describe("formulário cancelado sozinho, sem pedido pelo chat", () => {
  const cancelled = async (tool: "publicar_post" | "cancelar_agendamento") => {
    const { id } = await setup();
    if (tool === "cancelar_agendamento") {
      const byChat = await connect(null);
      const code = codeOf(await byChat.run("publicar_post", { rascunho: id, aprovacao_no_chat: "pedir" }));
      await byChat.run("publicar_post", { rascunho: id, aprovacao_no_chat: code });
    }
    const { run } = await connect({ action: "cancel" });
    return (await run(tool, { rascunho: id })).structuredContent as { proximoPasso?: string; codigo?: string };
  };

  it("não publica nem dá código, só ensina o caminho pelo chat", async () => {
    const out = await cancelled("publicar_post");
    expect(out).toMatchObject({ publicado: false, acao: "cancel" });
    expect(out.proximoPasso).toContain('aprovacao_no_chat: "pedir"');
    expect(out.codigo).toBeUndefined();
    expect(publishing.attempts).toHaveLength(0);
  });

  it("no cancelamento de agendamento, ensina sem_formulario e não apaga", async () => {
    const out = await cancelled("cancelar_agendamento");
    expect(out.proximoPasso).toContain("sem_formulario");
    expect(publishing.deleted).toHaveLength(0);
  });

  it("não ensina quando o chat está desligado ou a pessoa demorou a cancelar", async () => {
    delete vars.APROVACAO_NO_CHAT;
    expect((await cancelled("publicar_post")).proximoPasso).toBeUndefined();
    vars.APROVACAO_NO_CHAT = "sim";
    vars.APROVACAO_AUTO_CANCELA_MS = "0";
    expect((await cancelled("publicar_post")).proximoPasso).toBeUndefined();
    delete vars.APROVACAO_AUTO_CANCELA_MS;
  });
});

describe("post na Page", () => {
  it("manda a organização, mostra a Page na prévia e não salva para métricas", async () => {
    const { publish, run, id } = await setup({ pagina: "555", agendar_para: undefined });
    const asked = await publish("pedir");
    expect((asked.structuredContent as { previa: string }).previa).toContain("Page Page de Teste");
    await publish(codeOf(asked));
    expect(publishing.posts[0]?.body.platforms[0]?.platformOptions).toEqual({
      organizationUrn: "urn:li:organization:555",
    });
    await run("estado_da_publicacao", { rascunho: id });
    expect(await stubOf(PABLO).listPosts()).toEqual([]);
  });

  it("recusa uma Page que a conta não administra", async () => {
    const { run } = await connect(null);
    expect((await run("preparar_post", { texto: "x", pagina: "999" })).isError).toBe(true);
  });
});
