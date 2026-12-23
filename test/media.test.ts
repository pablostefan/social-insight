import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { connect, enableWrite, forms, textOf } from "./client";
import { files, JPEG, MP4, PDF, PNG } from "./fake-files";
import { publishing } from "./fake-zernio-publish";
import { PABLO, stubOf } from "./harness";

beforeEach(async () => {
  forms.length = 0;
  await runInDurableObject(stubOf(PABLO), async (_instance, state) => {
    await state.storage.deleteAll();
  });
});

type Run = Awaited<ReturnType<typeof connect>>["run"];
type Sent = { midia: string; uploadUrl: string };

/** O que o assistente faz com um arquivo local: pede o endereço e manda os bytes. */
async function upload(run: Run, nome: string, tipo: string, bytes: Uint8Array) {
  const out = (await run("enviar_midia", { nome, tipo, tamanho: bytes.length })).structuredContent as Sent;
  await fetch(out.uploadUrl, { method: "PUT", body: bytes.slice(), headers: { "Content-Type": tipo } });
  return out.midia;
}

async function session() {
  await enableWrite();
  return connect();
}

describe("arquivo local", () => {
  it("publica imagens com descrição, presas ao conteúdo", async () => {
    const { run, prepare } = await session();
    const one = await upload(run, "a.jpg", "image/jpeg", JPEG);
    const two = await upload(run, "b.png", "image/png", PNG);
    const id = await prepare({ texto: "Fotos", midia: [{ id: one, descricao: "Primeira" }, { id: two }] });
    expect((await run("publicar_post", { rascunho: id })).isError).toBeFalsy();
    expect(forms[0]).toMatch(/Arquivos: 1\) a\.jpg \(imagem, 1 KB, sha [0-9a-f]{8}, descrição: Primeira\) https:/);
    expect(publishing.posts[0]?.body.mediaItems).toEqual([
      { type: "image", url: "https://armazenamento.exemplo.com/up-1", altText: "Primeira" },
      { type: "image", url: "https://armazenamento.exemplo.com/up-2" },
    ]);
  });

  it("publica um PDF com título e um vídeo", async () => {
    const { run, prepare } = await session();
    const pdf = await upload(run, "relatorio.pdf", "application/pdf", PDF);
    await run("publicar_post", { rascunho: await prepare({ texto: "PDF", midia: [{ id: pdf }] }) });
    expect(publishing.posts[0]?.body.platforms[0]?.platformOptions).toEqual({ documentTitle: "relatorio" });
    const video = await upload(run, "v.mp4", "video/mp4", MP4);
    await run("publicar_post", { rascunho: await prepare({ texto: "Vídeo", midia: [{ id: video }] }) });
    expect(publishing.posts[1]?.body.mediaItems?.[0]?.type).toBe("video");
  });

  it("não publica se o arquivo mudar depois do rascunho", async () => {
    const { run, prepare } = await session();
    const media = await upload(run, "a.jpg", "image/jpeg", JPEG);
    const id = await prepare({ texto: "Trocado", midia: [{ id: media }] });
    files.stored.set("up-1", PNG.slice());
    expect(textOf(await run("publicar_post", { rascunho: id }))).toContain("mudou");
    expect(publishing.attempts).toHaveLength(0);
  });

  it("recusa conteúdo diferente do anunciado, arquivo que não chegou e mistura", async () => {
    const { run } = await session();
    const fake = await upload(run, "a.jpg", "image/jpeg", PNG);
    const refused = async (args: object) => textOf(await run("preparar_post", { texto: "x", ...args }));
    expect(await refused({ midia: [{ id: fake }] })).toContain("não é o que foi anunciado");
    const missing = await run("enviar_midia", { nome: "b.jpg", tipo: "image/jpeg", tamanho: 10 });
    expect(await refused({ midia: [{ id: (missing.structuredContent as Sent).midia }] })).toContain("não chegou");
    const image = await upload(run, "c.jpg", "image/jpeg", JPEG);
    const pdf = await upload(run, "d.pdf", "application/pdf", PDF);
    expect(await refused({ midia: [{ id: image }, { id: pdf }] })).toContain("sem misturar");
    expect(await refused({ midia: [{ id: "desconhecido" }] })).toContain("enviar_midia");
  });

  it("recusa tipo e tamanho fora do limite antes de abrir o envio", async () => {
    const { run } = await session();
    for (const args of [
      { nome: "a.exe", tipo: "application/x-msdownload", tamanho: 10 },
      { nome: "a.jpg", tipo: "image/jpeg", tamanho: 9 * 1024 * 1024 },
      { nome: "a.jpg" },
    ])
      expect((await run("enviar_midia", args)).isError).toBe(true);
    expect(files.uploads).toHaveLength(0);
  });

  it("exige a publicação ativada", async () => {
    const { run } = await connect();
    const out = await run("enviar_midia", { nome: "a.jpg", tipo: "image/jpeg", tamanho: 10 });
    expect(textOf(out)).toContain("publicação ativada");
    expect(files.uploads).toHaveLength(0);
  });
});

describe("arquivos num agendado", () => {
  const AGENDAR = { action: "accept" as const, content: { decisao: "Agendar" } };

  it("troca o horário sem reenviar arquivos, mesmo com o envio já expirado; e remove se pedido", async () => {
    await enableWrite();
    const { run, prepare } = await connect(AGENDAR);
    const media = await upload(run, "a.jpg", "image/jpeg", JPEG);
    const when = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const id = await prepare({ texto: "Com foto", midia: [{ id: media }], agendar_para: when });
    await run("publicar_post", { rascunho: id });
    files.stored.clear();
    const change = await connect({ action: "accept", content: { decisao: "Alterar" } });
    const later = new Date(Date.now() + 4 * 86_400_000).toISOString();
    const moved = await change.run("alterar_agendamento", { rascunho: id, agendar_para: later });
    expect(moved.isError).toBeFalsy();
    expect(publishing.updates[0]?.body).not.toHaveProperty("mediaItems");
    await change.run("alterar_agendamento", { rascunho: id, midia: [] });
    expect(publishing.updates[1]?.body.mediaItems).toEqual([]);
  });
});

describe("arquivo de um endereço público", () => {
  it("copia para o Zernio, seguindo redirecionamento público", async () => {
    files.site.set("/curto", "https://site.exemplo.com/foto.jpg");
    files.site.set("/foto.jpg", JPEG);
    const { run, prepare } = await session();
    const out = await run("enviar_midia", { url: "https://site.exemplo.com/curto" });
    expect(out.structuredContent).toMatchObject({ enviado: true, tipo: "image/jpeg", tamanho: JPEG.length });
    expect(files.stored.get("up-1")).toEqual(JPEG);
    const { midia } = out.structuredContent as Sent;
    await run("publicar_post", { rascunho: await prepare({ texto: "Do site", midia: [{ id: midia }] }) });
    expect(publishing.posts).toHaveLength(1);
  });

  it("recusa endereço interno, sem https, redirecionamento para fora da regra e página", async () => {
    files.site.set("/interno", "https://127.0.0.1/segredo");
    files.site.set("/pagina", new TextEncoder().encode("<html>não é arquivo</html>"));
    const { run } = await session();
    for (const url of [
      "http://site.exemplo.com/foto.jpg",
      "https://localhost/a.jpg",
      "https://10.0.0.1/a.jpg",
      "https://[::1]/a.jpg",
      "https://servico.internal/a.jpg",
      "https://usuario:senha@site.exemplo.com/a.jpg",
      "https://site.exemplo.com:8443/a.jpg",
      "https://site.exemplo.com/interno",
      "https://site.exemplo.com/pagina",
    ])
      expect((await run("enviar_midia", { url })).isError, url).toBe(true);
    expect(files.uploads).toHaveLength(0);
  });
});
