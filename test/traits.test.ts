import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatOf, mergeTraits, topicsOf } from "../src/domain/traits";
import { connect, enableWrite, textOf } from "./client";
import { publishing, URN } from "./fake-zernio-publish";
import { call, form, PABLO, stubOf, webLogin } from "./harness";

const OTHER = "urn:li:share:7540128000000000001";
const SCHEDULE = { action: "accept" as const, content: { decisao: "Agendar" } };

beforeEach(async () => {
  await runInDurableObject(stubOf(PABLO), async (_instance, state) => {
    await state.storage.deleteAll();
  });
});

describe("ficha", () => {
  it("normaliza o assunto e volta a ser sugestão quando muda sem o sim", () => {
    const first = mergeTraits(undefined, { assunto: "  Design   System ", abertura: "conquista", confirmada: true });
    expect(first).toEqual({ assunto: "design system", abertura: "conquista", confirmada: true });
    expect(mergeTraits(first, { assunto: "Design System" }).confirmada).toBe(true);
    expect(mergeTraits(first, { final: "convite" }).confirmada).toBe(false);
    expect(mergeTraits(first, { final: "convite", confirmada: true }).confirmada).toBe(true);
    expect(() => mergeTraits(first, {})).toThrow(RangeError);
    expect(() => mergeTraits(first, { assunto: "   " })).toThrow(RangeError);
  });

  it("tira o formato do conteúdo e ordena os assuntos por uso", () => {
    expect(formatOf({})).toBe("texto");
    expect(formatOf({ media: [{ kind: "document" }] })).toBe("documento");
    expect(formatOf({ poll: {} })).toBe("enquete");
    expect(formatOf({ reshareUrl: URN })).toBe("repost");
    const post = (assunto: string) => ({ traits: { assunto, confirmada: true } });
    expect(topicsOf([post("ia"), post("carreira"), post("carreira"), {}])).toEqual(["carreira", "ia"]);
  });
});

describe("ficha do rascunho ao post publicado", () => {
  it("passa para o post com data, hora e formato", async () => {
    await enableWrite();
    const { run, prepare } = await connect();
    const before = Date.now();
    const ficha = { assunto: "Mobile", abertura: "problema_real", final: "pergunta_especifica", confirmada: true };
    const id = await prepare({ texto: "Abri o app", ficha });
    await run("publicar_post", { rascunho: id });
    await run("estado_da_publicacao", { rascunho: id });
    const [post] = await stubOf(PABLO).listPosts();
    expect(post).toMatchObject({ urn: URN, traits: { ...ficha, assunto: "mobile", formato: "texto" } });
    expect(post?.publishedTime).toBeGreaterThanOrEqual(before);
    expect(post?.publishedAt).toBe(new Date(post?.publishedTime ?? 0).toISOString().slice(0, 10));
  });

  it("agendado usa a hora marcada e espera a revisão da semana seguinte", async () => {
    await enableWrite();
    publishing.legStatus = "scheduled";
    const { run, prepare } = await connect(SCHEDULE);
    const when = Math.floor(Date.now() / 60_000) * 60_000 + 3_600_000;
    const id = await prepare({ texto: "Depois", agendar_para: new Date(when).toISOString() });
    await run("publicar_post", { rascunho: id });
    publishing.legStatus = "published";
    vi.useFakeTimers({ toFake: ["Date"], now: when + 10 * 86_400_000 });
    try {
      const later = await connect();
      const state = await later.run("estado_da_publicacao", { rascunho: id });
      expect(state.structuredContent).toMatchObject({ status: "publicado" });
      expect((await stubOf(PABLO).listPosts())[0]).toMatchObject({ publishedTime: when });
    } finally {
      vi.useRealTimers();
    }
  });

  it("não troca a ficha já corrigida no post pela do rascunho", async () => {
    await enableWrite();
    const { run, prepare } = await connect();
    const id = await prepare({ texto: "Abri o app", ficha: { assunto: "mobile" } });
    await run("publicar_post", { rascunho: id });
    await run("salvar_post", { post: URN });
    await run("classificar_post", { post: URN, ficha: { assunto: "carreira", confirmada: true } });
    const again = await run("salvar_post", { post: URN, apelido: "app" });
    expect(again.structuredContent).toMatchObject({ salvo: { ficha: { assunto: "carreira" } } });
    await run("estado_da_publicacao", { rascunho: id });
    expect(await stubOf(PABLO).listPosts()).toMatchObject([
      { nickname: "app", text: "Abri o app", traits: { assunto: "carreira", formato: "texto", confirmada: true } },
    ]);
  });

  it("recusa característica fora da lista", async () => {
    const { run } = await connect();
    const out = await run("preparar_post", { texto: "Oi", ficha: { abertura: "inventada" } });
    expect(out.isError).toBe(true);
  });
});

describe("classificar_post", () => {
  it("só classifica post salvo e não perde texto nem apelido", async () => {
    const { run } = await connect();
    const missing = await run("classificar_post", { post: OTHER, ficha: { assunto: "IA" } });
    expect(textOf(missing)).toContain("salvar_post");
    await run("salvar_post", { post: OTHER, apelido: "antigo", texto: "Texto colado" });
    await run("classificar_post", { post: "antigo", ficha: { assunto: "IA", formato: "video", confirmada: true } });
    expect(await stubOf(PABLO).listPosts()).toMatchObject([
      { nickname: "antigo", text: "Texto colado", traits: { assunto: "ia", formato: "video", confirmada: true } },
    ]);
  });

  it("a lista vem sem os textos, que só saem a pedido", async () => {
    const { run } = await connect();
    await run("salvar_post", { post: OTHER, apelido: "antigo", texto: "Texto colado" });
    await run("classificar_post", { post: "antigo", ficha: { assunto: "IA" } });
    const plain = await run("listar_posts");
    expect(plain.structuredContent).toMatchObject({ posts: [{ temTexto: true }], assuntosUsados: ["ia"] });
    expect(textOf(plain)).not.toContain("Texto colado");
    const full = await run("listar_posts", { texto_de: ["antigo"] });
    expect(full.structuredContent).toMatchObject({ textos: [{ urn: OTHER, texto: "Texto colado" }] });
  });
});

describe("baixar e apagar os dados", () => {
  it("exige o csrf e a confirmação, e mantém a conexão", async () => {
    const { run, prepare } = await connect();
    await run("salvar_post", { post: OTHER, texto: "Texto colado" });
    await prepare({ texto: "Rascunho guardado" });
    const { session, csrf } = await webLogin();

    for (const path of ["baixar", "apagar"])
      expect((await call(`/conexoes/dados/${path}`, form({ csrf: "x", confirmo: "sim" }, session))).status).toBe(403);
    const file = await call("/conexoes/dados/baixar", form({ csrf }, session));
    expect(file.headers.get("Content-Disposition")).toContain("attachment");
    const data = await file.text();
    expect(JSON.parse(data)).toMatchObject({
      posts: [{ urn: OTHER, texto: "Texto colado" }],
      rascunhos: [{ texto: "Rascunho guardado", conta: expect.any(String), link: null }],
      arquivosEnviados: [],
    });
    expect(data).not.toMatch(/zer-access|idempotency/);

    expect((await call("/conexoes/dados/apagar", form({ csrf }, session))).status).toBe(400);
    expect(await stubOf(PABLO).listPosts()).toHaveLength(1);
    expect((await call("/conexoes/dados/apagar", form({ csrf, confirmo: "sim" }, session))).status).toBe(200);
    expect(await stubOf(PABLO).listPosts()).toHaveLength(0);
    expect(await stubOf(PABLO).listDrafts()).toHaveLength(0);
    expect(await stubOf(PABLO).connected()).toBe(true);
  });

  it("avisa do agendamento que ficou sem resposta e inclui a enquete na cópia", async () => {
    await enableWrite();
    const { run, prepare } = await connect(SCHEDULE);
    const when = new Date(Date.now() + 3_600_000).toISOString();
    const enquete = { pergunta: "Qual?", opcoes: ["A", "B"] };
    const id = await prepare({ texto: "Sem resposta", enquete, agendar_para: when });
    publishing.failWith = 500;
    await run("publicar_post", { rascunho: id });
    const { session, csrf } = await webLogin();
    const copy = await (await call("/conexoes/dados/baixar", form({ csrf }, session))).json();
    expect(copy).toMatchObject({ rascunhos: [{ situacao: "incerto", enquete }] });
    const html = await (await call("/conexoes/dados/apagar", form({ csrf, confirmo: "sim" }, session))).text();
    expect(html).toContain("1 agendamento(s) sem resposta");
  });

  it("apaga mais de 128 registros e não devolve a cota do dia", async () => {
    const stub = stubOf(PABLO);
    await stub.reservePublish("2026-12-23");
    for (let i = 0; i < 130; i++) await stub.savePost({ urn: `urn:li:share:${7540128000000000000n + BigInt(i)}` });
    expect(await stub.eraseData()).toBe(130);
    expect(await stub.listPosts()).toHaveLength(0);
    const quota = await runInDurableObject(stub, (_i, state) => state.storage.get("publish:2026-12-23"));
    expect(quota).toBe(1);
  });
});
