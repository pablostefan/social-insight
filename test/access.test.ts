/** Níveis Desligado / Ler / Ler e escrever, fuso escolhido e a tela de conexões. */
import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { formatSchedule, parseSchedule } from "../src/domain/schedule";
import { toZone } from "../src/domain/timing";
import { zoneLabel } from "../src/domain/zones";
import { accessOf, reduces, scopeFor, ZERNIO_SCOPES } from "../src/zernio/oauth";
import { connect, enable, textOf } from "./client";
import { call, form, locationOf, PABLO, stubOf, webLogin } from "./harness";

const URN = "urn:li:share:7540128000000000001";
const COMMENTS = `${ZERNIO_SCOPES} messaging:read messaging:write`;

beforeEach(() => runInDurableObject(stubOf(PABLO), (_, state) => state.storage.deleteAll()));

describe("escopos por nível", () => {
  it("cada área pede só o que o nível precisa, e comentários não puxam publicações", () => {
    expect(scopeFor({ publicacao: "off", comentarios: "off" })).toBe(ZERNIO_SCOPES);
    expect(scopeFor({ publicacao: "ler", comentarios: "off" })).toBe(`${ZERNIO_SCOPES} posts:read`);
    expect(scopeFor({ publicacao: "off", comentarios: "ler" })).toBe(`${ZERNIO_SCOPES} messaging:read`);
    expect(scopeFor({ publicacao: "off", comentarios: "escrever" })).toBe(COMMENTS);
    expect(accessOf(COMMENTS)).toEqual({ publicacao: "off", comentarios: "escrever" });
  });

  it("reconhece quando uma área desce, mesmo que a outra suba", () => {
    const now = { publicacao: "escrever", comentarios: "off" } as const;
    expect(reduces({ publicacao: "ler", comentarios: "escrever" }, now)).toBe(true);
    expect(reduces({ publicacao: "escrever", comentarios: "ler" }, now)).toBe(false);
  });
});

describe("tela de permissões com Ler", () => {
  it("pede ao Zernio só a leitura escolhida", async () => {
    const { session, csrf } = await webLogin();
    const choice = { csrf, publicacao: "ler", comentarios: "ler" };
    const to = locationOf(await call("/conexoes/permissoes", form(choice, session)));
    expect(to.searchParams.get("scope")).toBe(`${ZERNIO_SCOPES} posts:read messaging:read`);
  });

  it("ligar só comentários não liga publicações", async () => {
    await enable({ comentarios: "on" });
    expect(await stubOf(PABLO).access()).toEqual({ publicacao: "off", comentarios: "escrever" });
  });

  it("com Ler, o que escreve é recusado dizendo como mudar", async () => {
    await enable({ publicacao: "ler", comentarios: "ler" });
    const { run, prepare } = await connect();
    const rascunho = await prepare({ texto: "Oi" });
    const writes: [string, Record<string, unknown>, string][] = [
      ["publicar_post", { rascunho }, "Ler e publicar"],
      ["apagar_post", { post: URN }, "Ler e publicar"],
      ["enviar_midia", { nome: "a.png", tipo: "image/png", tamanho: 10 }, "Ler e publicar"],
      ["comentar", { post: URN, texto: "Oi" }, "Ler e responder"],
      ["curtir", { post: URN }, "Ler e responder"],
    ];
    for (const [name, args, level] of writes) {
      const result = await run(name, args);
      expect(result.isError, name).toBe(true);
      expect(textOf(result), name).toContain('está em "Ler"');
      expect(textOf(result), name).toContain(level);
    }
    expect((await run("listar_comentarios", { post: URN })).isError).toBeFalsy();
    expect(textOf(await run("conexoes"))).toContain('"comentarios": "só leitura"');
  });
});

describe("fuso escolhido", () => {
  const now = Date.parse("2026-12-23T12:00:00Z");

  it("vale para interpretar e mostrar o horário", () => {
    const at = parseSchedule("2026-12-24T09:00", now, "Europe/Lisbon");
    expect(new Date(at).toISOString()).toBe("2026-12-24T09:00:00.000Z");
    expect(formatSchedule(at, "Europe/Lisbon")).toBe("24/12/2026 às 09:00 (Lisboa, GMT)");
    expect(zoneLabel("America/Sao_Paulo", now)).toBe("São Paulo (GMT-3)");
  });

  it("move os horários de quando_postar", () => {
    const row = { dayOfWeek: 1, hour: 1, postCount: 1, metrics: {} };
    expect(toZone(row, "UTC", now)).toMatchObject({ dia: "segunda", hora: 1 });
    expect(toZone(row, "America/Sao_Paulo", now)).toMatchObject({ dia: "domingo", hora: 22 });
    expect(toZone(row, "Asia/Kolkata", now)).toMatchObject({ dia: "segunda", hora: 6, minuto: 30 });
  });

  it("entra no rascunho agendado e na prévia", async () => {
    await enable({ publicacao: "on" });
    const { run } = await connect();
    await run("preferencias", { fuso: "Europe/Lisbon" });
    const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const made = await run("preparar_post", { texto: "Oi", agendar_para: `${day}T09:00` });
    expect(made.isError, textOf(made)).toBeFalsy();
    const { id: rascunho } = (made.structuredContent as { rascunho: { id: string } }).rascunho;
    const draft = await stubOf(PABLO).getDraft(rascunho);
    expect(new Date(draft?.scheduledFor ?? 0).toISOString()).toBe(`${day}T09:00:00.000Z`);
    expect(draft?.timeZone).toBe("Europe/Lisbon");
  });

  it("um UTC gravado quando o fuso não valia vira São Paulo; escolhido agora, vale", async () => {
    const stub = stubOf(PABLO);
    expect((await stub.getPreferences()).fuso).toBe("America/Sao_Paulo");
    await stub.updatePreferences({ fuso: "UTC" });
    expect((await stub.getPreferences()).fuso).toBe("UTC");
  });
});

describe("visual da tela", () => {
  it("tem listas legíveis, três níveis e data brasileira nos programas", async () => {
    await connect();
    const { session } = await webLogin();
    const html = await (await call("/conexoes", { headers: { Cookie: session } })).text();
    expect(html).toContain('<option value="America/Sao_Paulo" selected>São Paulo (GMT-3)</option>');
    expect(html).toContain('<option value="pt-BR" selected>Português (Brasil)</option>');
    expect(html).toContain('value="ler"');
    expect(html).not.toContain("Ainda sem efeito");
    expect(html).not.toContain("Ligar também liga Publicações");
    expect(html).toMatch(/desde \d{2}\/\d{2}\/\d{4}/);
    expect(html).toContain('class="btn danger">Desconectar tudo');
  });
});
