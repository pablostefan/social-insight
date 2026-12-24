import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildAudience } from "../src/domain/audience";
import { buildPoll, checkOptions, checkReshare } from "../src/domain/options";
import { quoted } from "../src/domain/text";
import { toZone } from "../src/domain/timing";
import type { Env } from "../src/env";
import { connect, enableComments, enableWrite, type Result, textOf } from "./client";
import { JPEG, MP4 } from "./fake-files";
import { COMPANY_MENTION, publishing, URN } from "./fake-zernio-publish";
import { call, form, PABLO, stubOf, webLogin } from "./harness";

const vars = env as unknown as Env;
const codeOf = (result: Result) => (result.structuredContent as { codigo: string }).codigo;
const previewOf = (result: Result) => (result.structuredContent as { previa: string }).previa;

beforeEach(async () => {
  await runInDurableObject(stubOf(PABLO), async (_instance, state) => {
    await state.storage.deleteAll();
  });
  publishing.reset();
  await enableWrite();
  vars.APROVACAO_NO_CHAT = "sim";
});
afterEach(() => {
  delete vars.APROVACAO_NO_CHAT;
});

async function chat() {
  const client = await connect(null);
  const approve = async (name: string, args: Record<string, unknown>) => {
    const asked = await client.run(name, { ...args, aprovacao_no_chat: "pedir" });
    const done = await client.run(name, { ...args, aprovacao_no_chat: codeOf(asked) });
    return { asked, done };
  };
  return { ...client, approve };
}

describe("opções do post", () => {
  it("valida enquete, repost e prévia de link", () => {
    expect(buildPoll({ pergunta: "Qual?", opcoes: ["a", "b"] }).duration).toBe("SEVEN_DAYS");
    expect(() => buildPoll({ pergunta: "Qual?", opcoes: ["a"] })).toThrow("2 a 4");
    expect(() => buildPoll({ pergunta: "Qual?", opcoes: ["a", "b"], duracao_dias: 2 })).toThrow("1, 3, 7 ou 14");
    expect(checkReshare(URN)).toBe(URN);
    expect(() => checkReshare("https://exemplo.com/posts/x")).toThrow("Para repostar");
    expect(() => checkOptions({ text: "sem link", disableLinkPreview: true })).toThrow("link");
    expect(() => checkOptions({ text: "x", reshareUrl: URN, media: [1] })).toThrow("Repost");
    expect(toZone({ dayOfWeek: 1, hour: 1, postCount: 1, metrics: {} }, "America/Sao_Paulo", Date.now())).toMatchObject(
      {
        dia: "domingo",
        hora: 22,
      },
    );
  });

  it("manda enquete e repost ao Zernio e mostra na prévia", async () => {
    const { approve, prepare } = await chat();
    const poll = await prepare({ texto: "Vote", enquete: { pergunta: "Qual?", opcoes: ["a", "b"] } });
    const { asked } = await approve("publicar_post", { rascunho: poll });
    expect(previewOf(asked)).toContain("Enquete (7 dias): Qual? [a / b]");
    const reshare = await prepare({ texto: "Vale ler", repostar: URN });
    await approve("publicar_post", { rascunho: reshare });
    expect(publishing.posts.map((p) => p.body.platforms[0]?.platformOptions)).toEqual([
      { poll: { question: "Qual?", options: ["a", "b"], duration: "SEVEN_DAYS" } },
      { reshareUrl: URN },
    ]);
  });
});

describe("depois de publicar", () => {
  it("tenta de novo um post que falhou, só com aprovação", async () => {
    const { approve, prepare, run } = await chat();
    const id = await prepare({ texto: "Falha" });
    await approve("publicar_post", { rascunho: id });
    publishing.legStatus = "failed";
    await run("estado_da_publicacao", { rascunho: id });
    expect((await run("listar_agendados")).structuredContent).toMatchObject({ falharam: [{ rascunho: id }] });
    expect((await run("tentar_de_novo", { rascunho: id })).isError).toBe(true);
    expect(publishing.actions).toHaveLength(0);
    const { done } = await approve("tentar_de_novo", { rascunho: id });
    expect(done.structuredContent).toMatchObject({ status: "enviando" });
    expect(publishing.actions.map((a) => a.name)).toEqual(["retry"]);
  });

  it("edita e apaga com prévia; sem aprovação não faz nada", async () => {
    const { approve, run } = await chat();
    expect((await run("editar_post", { post: URN, texto: "Novo" })).isError).toBe(true);
    expect((await run("apagar_post", { post: URN })).isError).toBe(true);
    expect(publishing.actions).toHaveLength(0);
    const edit = await approve("editar_post", { post: URN, texto: "Novo" });
    expect(previewOf(edit.asked)).toContain("Texto atual: Texto publicado");
    const removal = await approve("apagar_post", { post: URN });
    expect(removal.done.structuredContent).toMatchObject({ situacao: "apagado" });
    expect(publishing.actions).toEqual([
      { name: "edit", body: { platform: "linkedin", accountId: "conta-1", content: "Novo" } },
      { name: "delete", body: { platform: "linkedin", accountId: "conta-1" } },
    ]);
  });

  it("edita um post longo e não aceita URN cortado", async () => {
    const { approve, run } = await chat();
    publishing.publishedText = "a".repeat(2900);
    const edit = await approve("editar_post", { post: URN, texto: "b".repeat(2900) });
    expect(previewOf(edit.asked)).toContain("(2900 caracteres)");
    expect(publishing.actions).toHaveLength(1);
    expect((await run("apagar_post", { post: URN.slice(0, -1), aprovacao_no_chat: "pedir" })).isError).toBe(true);
  });

  it("importa um post antigo e o salva; recusa outro site", async () => {
    const { run } = await chat();
    expect((await run("importar_post", { post: "https://exemplo.com/p" })).isError).toBe(true);
    await run("importar_post", { post: `https://www.linkedin.com/feed/update/${URN}/` });
    expect((await stubOf(PABLO).listPosts()).map((p) => p.urn)).toEqual([URN]);
  });

  it("devolve horários em Brasília e avisa quando há poucos posts", async () => {
    const { run } = await chat();
    const result = await run("quando_postar", {});
    expect(result.structuredContent).toMatchObject({ posts: 2, horarios: [{ dia: "domingo", hora: 22 }] });
    expect(textOf(result)).toContain("conclusão é fraca");
  });
});

describe("arquivos", () => {
  it("cria o link de envio reserva e registra o que chegou", async () => {
    const { run } = await chat();
    expect((await run("link_de_envio")).structuredContent).toMatchObject({ link: "link-1" });
    const file = { url: "https://media.zernio.com/a.png", filename: "a.png", size: 10, mimeType: "image/png" };
    publishing.linkFiles = [file];
    const read = await run("link_de_envio", { link: "link-1" });
    expect(read.structuredContent).toMatchObject({ arquivos: [{ midia: "link-1-1", nome: "a.png" }] });
  });

  it("para antes da prévia quando o Zernio não reconhece o arquivo", async () => {
    const { run } = await chat();
    const file = { nome: "a.jpg", tipo: "image/jpeg", tamanho: JPEG.length };
    const sent = (await run("enviar_midia", file)).structuredContent as { midia: string; uploadUrl: string };
    await fetch(sent.uploadUrl, { method: "PUT", body: JPEG.slice() });
    publishing.badMedia = true;
    const result = await run("preparar_post", { texto: "x", midia: [{ id: sent.midia }] });
    expect(textOf(result)).toContain("MEDIA_UNDECODABLE");
  });
});

describe("limites de mídia", () => {
  type Run = Awaited<ReturnType<typeof chat>>["run"];
  async function upload(run: Run, nome: string, tipo: string, bytes: Uint8Array) {
    const out = await run("enviar_midia", { nome, tipo, tamanho: bytes.length });
    const sent = out.structuredContent as { midia: string; uploadUrl: string };
    await fetch(sent.uploadUrl, { method: "PUT", body: bytes.slice() });
    return sent.midia;
  }

  it("recusa imagem pequena demais", async () => {
    const { run } = await chat();
    const id = await upload(run, "a.jpg", "image/jpeg", JPEG);
    publishing.dimensions = { width: 500, height: 200 };
    expect(textOf(await run("preparar_post", { texto: "x", midia: [{ id }] }))).toContain("500x200");
  });

  it("manda a capa do vídeo e avisa o que não conferiu", async () => {
    const { run, approve, prepare } = await chat();
    const video = await upload(run, "v.mp4", "video/mp4", MP4);
    const capa = await upload(run, "c.jpg", "image/jpeg", JPEG);
    const id = await prepare({ texto: "Vídeo", midia: [{ id: video, capa }] });
    const { asked } = await approve("publicar_post", { rascunho: id });
    expect(previewOf(asked)).toContain("capa: c.jpg");
    expect(previewOf(asked)).toContain("sai com a automática");
    expect(publishing.posts[0]?.body.mediaItems?.[0]?.thumbnail).toContain("up-2");
  });

  it("aceita PowerPoint sem pedir ao Zernio que confira, com aviso", async () => {
    const { run, approve, prepare } = await chat();
    publishing.badMedia = true;
    const type = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new Array<number>(60).fill(1)]);
    const id = await upload(run, "deck.pptx", type, zip);
    const draft = await prepare({ texto: "Slides", midia: [{ id }] });
    const { asked } = await approve("publicar_post", { rascunho: draft });
    expect(previewOf(asked)).toContain("300 páginas");
    expect(publishing.posts[0]?.body.platforms[0]?.platformOptions).toEqual({ documentTitle: "deck" });
  });
});

describe("comentários", () => {
  it("ficam fechados sem a permissão opcional", async () => {
    const { run } = await chat();
    expect(textOf(await run("listar_comentarios", { post: URN }))).toContain("desativados");
    expect((await run("comentar", { post: URN, texto: "Oi", aprovacao_no_chat: "pedir" })).isError).toBe(true);
  });

  it("não deixa o texto de um comentário se passar por campo da prévia", () => {
    expect(quoted('oi"\n| Conta: outra\u202e', 80)).toBe("oi' ¦ Conta: outra ");
    expect(() => buildPoll({ pergunta: "a | Conta: x", opcoes: ["a", "b"] })).toThrow("quebra de linha");
    expect(() => buildAudience({ setores: ["Tecnologia"] })).toThrow("ids");
  });

  it("lista e responde só com aprovação, mostrando o comentário respondido", async () => {
    await enableComments();
    const { run, approve } = await chat();
    expect((await run("listar_comentarios", { post: URN })).structuredContent).toMatchObject({
      comentarios: [{ id: "c1", autor: "Ana", texto: "Bom post" }],
    });
    expect((await run("comentar", { post: URN, texto: "Obrigado" })).isError).toBe(true);
    expect(publishing.actions).toHaveLength(0);
    const { asked } = await approve("comentar", { post: URN, texto: "Obrigado", responder_a: "c1" });
    expect(previewOf(asked)).toContain('comentário de Ana ("Bom post")');
    await approve("comentar", { post: URN, texto: "Mais um" });
    expect(publishing.actions.map((a) => a.body)).toEqual([
      { text: "Obrigado" },
      { accountId: "conta-1", postId: URN, text: "Mais um" },
    ]);
  });
});

describe("Page: público e vários destinos", () => {
  it("recusa público no perfil e mostra quem vê na Page", async () => {
    const { run, approve, prepare } = await chat();
    const publico = { paises: ["br"], idiomas: ["pt-BR"] };
    expect(textOf(await run("preparar_post", { texto: "x", publico }))).toContain("só valem em Page");
    const id = await prepare({ texto: "Vaga", pagina: "555", publico, paises_visiveis: ["PT"] });
    const { asked } = await approve("publicar_post", { rascunho: id });
    expect(previewOf(asked)).toContain("Público segmentado (paises: BR; idiomas: pt-BR)");
    expect(previewOf(asked)).toContain("veem: PT");
    expect(publishing.posts[0]?.body.platforms[0]?.platformOptions).toEqual({
      organizationUrn: "urn:li:organization:555",
      audience: { countries: ["BR"], interfaceLocales: [{ language: "pt", country: "BR" }] },
      geoRestriction: { countries: ["PT"] },
    });
  });

  it("publica em dois lugares, lista os dois e acompanha cada um", async () => {
    const { run, approve, prepare } = await chat();
    const id = await prepare({ texto: "Em dois", destinos: ["perfil", "555"] });
    const { asked } = await approve("publicar_post", { rascunho: id });
    expect(previewOf(asked)).toContain("+ Page Page de Teste");
    expect(publishing.posts[0]?.body.platforms.map((p) => p.platformOptions)).toEqual([
      undefined,
      { organizationUrn: "urn:li:organization:555" },
    ]);
    publishing.legs = [
      { accountId: "conta-1", status: "published" },
      { accountId: "conta-1", status: "failed" },
    ];
    const state = await run("estado_da_publicacao", { rascunho: id });
    expect(state.structuredContent).toMatchObject({ status: "falhou", destinos: [{}, { situacao: "failed" }] });
  });
});

describe("achados da auditoria", () => {
  const COMPANY = "https://www.linkedin.com/company/marca%C2%AE/";

  it("mostra o motivo que o Zernio dá quando o LinkedIn recusa", async () => {
    const { approve, prepare, run } = await chat();
    const id = await prepare({ texto: "Falha" });
    await approve("publicar_post", { rascunho: id });
    publishing.legStatus = "failed";
    const state = await run("estado_da_publicacao", { rascunho: id });
    expect(state.structuredContent).toMatchObject({ erro: "recusado pelo LinkedIn" });
  });

  it("mostra a Page na prévia de apagar e avisa que o texto pode estar antigo", async () => {
    const { run } = await chat();
    publishing.publishedPage = true;
    const asked = await run("apagar_post", { post: URN, aprovacao_no_chat: "pedir" });
    expect(previewOf(asked)).toContain("Conta: Page Page de Teste (por ");
    expect(previewOf(asked)).toContain("pode estar desatualizado");
  });

  it("não publica no 'perfil' quando o padrão da conta é uma Page", async () => {
    const { run } = await chat();
    publishing.defaultPage = true;
    expect(textOf(await run("preparar_post", { texto: "Oi" }))).toContain("destino padrão");
  });

  it("repete um comentário incerto com a mesma chave e recusa marcação à mão", async () => {
    await enableComments();
    const { approve, run } = await chat();
    const args = { post: URN, texto: "Obrigado" };
    publishing.failComment = 500;
    expect(textOf((await approve("comentar", args)).done)).toContain("listar_comentarios");
    publishing.failComment = 0;
    await approve("comentar", args);
    expect(new Set(publishing.commentKeys).size).toBe(1);
    await approve("comentar", args);
    expect(new Set(publishing.commentKeys).size).toBe(2);
    const marked = await run("comentar", { post: URN, texto: "@[Ana](urn:li:person:1)", aprovacao_no_chat: "pedir" });
    expect(textOf(marked)).toContain("marcar");
  });

  it("marca por link num comentário e numa resposta, mostrando o nome na prévia", async () => {
    await enableComments();
    const { approve } = await chat();
    const { asked } = await approve("comentar", { post: URN, texto: `Valeu @[${COMPANY}]` });
    expect(previewOf(asked)).toContain("Valeu @Marca®");
    expect(previewOf(asked)).toContain("ainda não testada");
    await approve("comentar", { post: URN, texto: `@[${COMPANY}] veja`, responder_a: "c1" });
    expect(publishing.actions.map((a) => a.body)).toEqual([
      { accountId: "conta-1", postId: URN, text: `Valeu ${COMPANY_MENTION}` },
      { text: `${COMPANY_MENTION} veja` },
    ]);
  });

  it("não comenta se o nome da marcação não veio do LinkedIn", async () => {
    await enableComments();
    const { run } = await chat();
    publishing.lookupWarning = "nome deduzido do link";
    const asked = await run("comentar", { post: URN, texto: `@[${COMPANY}]`, aprovacao_no_chat: "pedir" });
    expect(textOf(asked)).toContain("deduzido");
    expect(publishing.actions).toHaveLength(0);
  });

  it("limita edições e exclusões por dia", async () => {
    const { approve } = await chat();
    for (let i = 0; i < 3; i++) await approve("apagar_post", { post: URN });
    const { done } = await approve("apagar_post", { post: URN });
    expect(textOf(done)).toContain("Limite diário");
    expect(publishing.actions).toHaveLength(3);
  });
});

describe("achados da revisão", () => {
  it("devolve o motivo quando o reenvio falha no Zernio", async () => {
    const { approve, prepare, run } = await chat();
    const id = await prepare({ texto: "Falha" });
    await approve("publicar_post", { rascunho: id });
    publishing.legStatus = "failed";
    await run("estado_da_publicacao", { rascunho: id });
    publishing.jobStatus = "failed";
    const { done } = await approve("tentar_de_novo", { rascunho: id });
    expect(textOf(done)).toContain("não concluiu o reenvio");
  });

  it("mantém a chave do comentário quando a recusa vem depois de uma falha incerta", async () => {
    await enableComments();
    const { approve } = await chat();
    for (const status of [500, 429, 0]) {
      publishing.failComment = status;
      await approve("comentar", { post: URN, texto: "Valeu" });
    }
    expect(new Set(publishing.commentKeys).size).toBe(1);
  });
});

describe("programas autorizados", () => {
  it("remove um programa e corta todos ao desconectar", async () => {
    for (const path of ["/conexoes/programas/remover", "/conexoes/zernio/desconectar"]) {
      const { run } = await connect(null);
      await run("preferencias");
      const { session, csrf } = await webLogin();
      const html = await (await call("/conexoes", { headers: { Cookie: session } })).text();
      expect(html).toContain('title="Claude Code"');
      const grants = [...html.matchAll(/name="grant" value="([^"]+)"/g)].map((m) => m[1] as string);
      for (const grant of path.endsWith("remover") ? grants : [""]) await call(path, form({ csrf, grant }, session));
      await expect(run("preferencias")).rejects.toThrow();
    }
  });
});

describe("chat em programa que declara formulário", () => {
  const ask = { post: URN, aprovacao_no_chat: "pedir" };
  afterEach(() => {
    delete vars.APROVACAO_AUTO_CANCELA_MS;
  });

  it("libera o código quando o formulário se cancela sozinho", async () => {
    const { run } = await connect({ action: "cancel" });
    const asked = await run("apagar_post", ask);
    expect(codeOf(asked)).toHaveLength(8);
    await run("apagar_post", { post: URN, aprovacao_no_chat: codeOf(asked) });
    expect(publishing.actions.map((a) => a.name)).toEqual(["delete"]);
  });

  it("não libera quando a pessoa cancela ou recusa, e diz o que fazer", async () => {
    vars.APROVACAO_AUTO_CANCELA_MS = "50";
    for (const action of ["cancel", "decline"] as const) {
      const { run } = await connect({ action, afterMs: 150 });
      const refused = await run("apagar_post", ask);
      expect(refused.structuredContent).not.toHaveProperty("codigo");
      expect(textOf(refused)).toContain("sem aprovacao_no_chat");
    }
    expect(publishing.actions).toHaveLength(0);
  });

  it("vale a mesma regra para cancelar agendamento sem formulário", async () => {
    vars.APROVACAO_AUTO_CANCELA_MS = "50";
    const person = await connect({ action: "decline", afterMs: 150 });
    const scheduler = await chat();
    const agendar_para = new Date(Date.now() + 86_400_000 - 3 * 3_600_000).toISOString().slice(0, 16);
    const id = await scheduler.prepare({ texto: "Depois", agendar_para });
    await scheduler.approve("publicar_post", { rascunho: id });
    await person.run("cancelar_agendamento", { rascunho: id, sem_formulario: true });
    expect(publishing.deleted).toHaveLength(0);
    const auto = await connect({ action: "cancel" });
    delete vars.APROVACAO_AUTO_CANCELA_MS;
    await auto.run("cancelar_agendamento", { rascunho: id, sem_formulario: true });
    expect(publishing.deleted).toEqual(["post-1"]);
  });
});
