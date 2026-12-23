import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatSchedule, localTime, parseSchedule } from "../src/domain/schedule";
import { type Answer, connect, enableWrite, forms, textOf } from "./client";
import { publishing } from "./fake-zernio-publish";
import { PABLO, stubOf } from "./harness";

beforeEach(async () => {
  forms.length = 0;
  vi.useRealTimers();
  await runInDurableObject(stubOf(PABLO), async (_instance, state) => {
    await state.storage.deleteAll();
  });
});

const DAY = 24 * 60 * 60_000;
/** Daqui a `days` dias, ao meio-dia de Brasília. */
const noon = (days: number) => `${localTime(Date.now() + days * DAY).slice(0, 10)}T12:00`;

const answer = (decisao: string): Answer => ({ action: "accept", content: { decisao } });

async function scheduled(texto = "Agendado", when = noon(2)) {
  await enableWrite();
  const { run, prepare } = await connect(answer("Agendar"));
  const id = await prepare({ texto, agendar_para: when });
  await run("publicar_post", { rascunho: id });
  publishing.legStatus = "scheduled";
  return id;
}

const slots = () =>
  runInDurableObject(stubOf(PABLO), async (_instance, state) =>
    [...(await state.storage.list<number>({ prefix: "publish:" })).values()].reduce((a, b) => a + b, 0),
  );

describe("horário de Brasília", () => {
  it("converte, mostra e recusa passado, perto demais e data que não existe", () => {
    const now = Date.parse("2026-12-23T12:00:00Z");
    expect(new Date(parseSchedule("2026-12-24T09:00", now)).toISOString()).toBe("2026-12-24T12:00:00.000Z");
    expect(parseSchedule("2026-12-24T09:00:00-03:00", now)).toBe(parseSchedule("2026-12-24T12:00:00Z", now));
    expect(formatSchedule(Date.parse("2026-12-24T12:00:00Z"))).toBe("24/12/2026 às 09:00 (horário de Brasília)");
    for (const bad of ["2026-12-23T09:04", "2026-12-22T09:00", "2027-02-31T09:00", "amanhã", "2028-12-24T09:00"])
      expect(() => parseSchedule(bad, now), bad).toThrow(RangeError);
  });
});

describe("agendar", () => {
  it("mostra o horário no formulário e manda scheduledFor com o fuso", async () => {
    const id = await scheduled("Para depois");
    expect(forms[0]).toContain("Quando: ");
    expect(publishing.posts[0]?.body).toMatchObject({ timezone: "America/Sao_Paulo" });
    expect(publishing.posts[0]?.body).not.toHaveProperty("publishNow");
    const { run } = await connect();
    expect((await run("listar_agendados")).structuredContent).toMatchObject({
      agendados: [{ rascunho: id, texto: "Para depois" }],
    });
    expect((await run("publicar_post", { rascunho: id })).isError).toBe(true);
    expect(publishing.attempts).toHaveLength(1);
  });

  it("não envia se a hora passar enquanto o formulário espera", async () => {
    await enableWrite();
    vi.useFakeTimers({ toFake: ["Date"] });
    const { run, prepare } = await connect(answer("Agendar"));
    const id = await prepare({ texto: "Demorou", agendar_para: new Date(Date.now() + 6 * 60_000).toISOString() });
    vi.setSystemTime(Date.now() + 2 * 60_000);
    expect(textOf(await run("publicar_post", { rascunho: id }))).toContain("5 minutos");
    expect(publishing.attempts).toHaveLength(0);
  });

  it("limita três por dia de saída, não por dia do pedido", async () => {
    await enableWrite();
    const { run, prepare } = await connect(answer("Agendar"));
    const send = async (texto: string, days: number) =>
      run("publicar_post", { rascunho: await prepare({ texto, agendar_para: noon(days) }) });
    for (const n of [1, 2, 3]) expect((await send(`dia2-${n}`, 2)).isError).toBeFalsy();
    expect(textOf(await send("quarto", 2))).toContain("Limite diário");
    expect((await send("outro dia", 3)).isError).toBeFalsy();
  });
});

describe("alterar", () => {
  it("pede formulário com o resultado e manda o conteúdo inteiro", async () => {
    const id = await scheduled();
    const { run } = await connect(answer("Alterar"));
    const out = await run("alterar_agendamento", { rascunho: id, texto: "Novo texto", agendar_para: noon(4) });
    expect(out.structuredContent).toMatchObject({ status: "agendado" });
    expect(forms.at(-1)).toContain("ALTERAR o post agendado");
    expect(forms.at(-1)).toContain("Texto: Novo texto");
    expect(publishing.updates[0]?.body).toMatchObject({ content: "Novo texto" });
    expect(publishing.updates[0]?.body).not.toHaveProperty("mediaItems");
    expect(await slots()).toBe(1);
  });

  it("sem aprovação não muda; recusa do Zernio mantém o que havia", async () => {
    const id = await scheduled();
    await (await connect({ action: "decline" })).run("alterar_agendamento", { rascunho: id, texto: "Não" });
    expect(publishing.updates).toHaveLength(0);
    publishing.failChange = 422;
    const { run } = await connect(answer("Alterar"));
    const out = await run("alterar_agendamento", { rascunho: id, texto: "Não", agendar_para: noon(5) });
    expect(textOf(out)).toContain("nada mudou");
    expect((await run("listar_agendados")).structuredContent).toMatchObject({ agendados: [{ texto: "Agendado" }] });
    expect(await slots()).toBe(1);
  });
});

describe("alterar só o comentário", () => {
  it("não tropeça na marcação já resolvida do texto", async () => {
    const id = await scheduled("Com @[https://www.linkedin.com/company/marca%C2%AE/]");
    const { run } = await connect(answer("Alterar"));
    const out = await run("alterar_agendamento", { rascunho: id, primeiro_comentario: "Link aqui" });
    expect(out.isError).toBeFalsy();
    expect(publishing.updates[0]?.body.content).toContain("urn:li:organization:123");
    expect(publishing.updates[0]?.body.platforms[0]?.platformOptions).toEqual({ firstComment: "Link aqui" });
  });
});

describe("cancelar", () => {
  it("só apaga com o formulário aprovado e devolve a vaga do dia", async () => {
    const id = await scheduled();
    await (await connect(answer("Manter agendado"))).run("cancelar_agendamento", { rascunho: id });
    expect(publishing.deleted).toHaveLength(0);
    const { run } = await connect(answer("Cancelar agendamento"));
    expect((await run("cancelar_agendamento", { rascunho: id })).structuredContent).toMatchObject({
      status: "cancelado",
    });
    expect(forms.at(-1)).toContain("CANCELAR o agendamento");
    expect(publishing.deleted).toEqual(["post-1"]);
    expect(await slots()).toBe(0);
    expect((await run("cancelar_agendamento", { rascunho: id })).isError).toBe(true);
  });

  it("recusa mexer quando já está na hora", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const id = await scheduled("Quase", new Date(Date.now() + 10 * 60_000).toISOString());
    vi.setSystemTime(Date.now() + 9 * 60_000);
    const { run } = await connect(answer("Cancelar agendamento"));
    expect(textOf(await run("cancelar_agendamento", { rascunho: id }))).toContain("2 minutos");
    expect(publishing.deleted).toHaveLength(0);
  });
});

describe("achados da revisão", () => {
  const stored = (id: string) => stubOf(PABLO).getDraft(id);

  it("remarcar para longe leva a validade do rascunho junto", async () => {
    const id = await scheduled();
    const { run } = await connect(answer("Alterar"));
    await run("alterar_agendamento", { rascunho: id, agendar_para: noon(30) });
    const draft = await stored(id);
    expect(draft?.expiresAt).toBeGreaterThan(draft?.scheduledFor ?? Number.POSITIVE_INFINITY);
  });

  it("dois cancelamentos ao mesmo tempo não liberam a vaga de outro post", async () => {
    const first = await scheduled("Um");
    await scheduled("Dois");
    const { run } = await connect(answer("Cancelar agendamento"));
    await Promise.all([1, 2].map(() => run("cancelar_agendamento", { rascunho: first })));
    expect(await slots()).toBe(1);
  });

  it("agendado incerto perto da hora ainda pode ser reenviado com a mesma chave", async () => {
    await enableWrite();
    vi.useFakeTimers({ toFake: ["Date"] });
    const { run, prepare } = await connect(answer("Agendar"));
    const id = await prepare({ texto: "Incerto", agendar_para: new Date(Date.now() + 10 * 60_000).toISOString() });
    publishing.failWith = 500;
    await run("publicar_post", { rascunho: id });
    publishing.failWith = 0;
    vi.setSystemTime(Date.now() + 7 * 60_000);
    expect((await run("publicar_post", { rascunho: id })).structuredContent).toMatchObject({ status: "agendado" });
    expect(new Set(publishing.attempts.map((a) => a.key)).size).toBe(1);
  });

  it("alteração sem resposta guarda o horário mais tarde e não devolve vaga", async () => {
    const id = await scheduled();
    publishing.failChange = 500;
    const { run } = await connect(answer("Alterar"));
    await run("alterar_agendamento", { rascunho: id, agendar_para: noon(5) });
    expect((await stored(id))?.scheduledFor).toBe(parseSchedule(noon(5), Date.now()));
    expect(await slots()).toBe(2);
  });
});
