import { describe, expect, it } from "vitest";
import {
  approvalHash,
  DRAFT_TTL_MS,
  formatApprovalMessage,
  isDraftExpired,
  MAX_ELICIT_MESSAGE_LENGTH,
  MAX_POST_LENGTH,
  validateDraftText,
} from "../src/domain/drafts";
import { findMentions, reservedCharacters, validateMentionUrl } from "../src/domain/mentions";
import { daysBetween } from "../src/domain/period";
import { estimatedDate, normalizePostMetrics, parsePostUrn } from "../src/domain/posts";
import { DEFAULT_PREFERENCES, mergePreferences } from "../src/domain/preferences";

describe("identificador do post", () => {
  const urn = "urn:li:share:7540128000000000001";
  it("aceita URN, codigo de incorporacao e link com share", () => {
    expect(parsePostUrn(urn)).toBe(urn);
    expect(
      parsePostUrn(`<iframe src="https://www.linkedin.com/embed/feed/update/urn%3Ali%3Ashare%3A7540128000000000001">`),
    ).toBe(urn);
    expect(parsePostUrn("https://www.linkedin.com/posts/pessoa_tema-share-7540128000000000001-ab12")).toBe(urn);
  });
  it("recusa activity; o lnkd.in sozinho não traz o identificador", () => {
    expect(parsePostUrn("urn:li:activity:7541095000000000000")).toBeNull();
    expect(parsePostUrn("https://lnkd.in/p/exemplo01")).toBeNull();
  });
  it("estima a data pelo numero", () => {
    expect(estimatedDate(urn)).toBe("2026-12-19");
  });
});

describe("metricas de post", () => {
  it("converte clicks 0 em null sem alterar o objeto original", () => {
    const raw = { impressions: 50, clicks: 0, profileViews: 4 };
    expect(normalizePostMetrics(raw)).toEqual({ impressions: 50, clicks: null, profileViews: 4 });
    expect(raw.clicks).toBe(0);
  });
  it("preserva clicks positivo, null e ausencia da chave", () => {
    expect(normalizePostMetrics({ impressions: 50, clicks: 3 })).toEqual({ impressions: 50, clicks: 3 });
    expect(normalizePostMetrics({ impressions: 50, clicks: null })).toEqual({ impressions: 50, clicks: null });
    expect(normalizePostMetrics({ impressions: 50 })).toEqual({ impressions: 50 });
  });
});

describe("periodo", () => {
  it("inclui as duas pontas", () => {
    expect(daysBetween("2026-12-30", "2027-01-01", 5)).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
  });
  it("recusa data invalida, invertida ou longa demais", () => {
    for (const [from, to] of [
      ["2026-02-30", "2026-03-01"],
      ["2026-12-02", "2026-12-01"],
      ["2026-01-01", "2026-12-31"],
    ])
      expect(() => daysBetween(from ?? "", to ?? "", 31)).toThrow(RangeError);
  });
});

describe("preferencias", () => {
  it("usa os valores padrao quando nada foi salvo", () => {
    expect(mergePreferences(undefined, {})).toEqual(DEFAULT_PREFERENCES);
    expect(DEFAULT_PREFERENCES).toEqual({ fuso: "America/Sao_Paulo", idioma: "pt-BR", tomDeEscrita: null });
  });

  it("atualiza campos informados, preserva os outros e limpa o tom", () => {
    const first = mergePreferences(undefined, { fuso: "America/Sao_Paulo", tomDeEscrita: "direto e tecnico" });
    expect(first).toEqual({ fuso: "America/Sao_Paulo", idioma: "pt-BR", tomDeEscrita: "direto e tecnico" });
    const second = mergePreferences(first, { idioma: "en-US" });
    expect(second).toEqual({ fuso: "America/Sao_Paulo", idioma: "en-US", tomDeEscrita: "direto e tecnico" });
    expect(mergePreferences(second, { tomDeEscrita: "   " }).tomDeEscrita).toBeNull();
    expect(mergePreferences(second, { tomDeEscrita: null }).tomDeEscrita).toBeNull();
  });

  it("recusa fuso invalido, idioma invalido ou tom longo demais", () => {
    expect(() => mergePreferences(undefined, { fuso: "Mars/Olympus" })).toThrow(RangeError);
    expect(() => mergePreferences(undefined, { idioma: "123" })).toThrow(RangeError);
    expect(() => mergePreferences(undefined, { tomDeEscrita: "a".repeat(201) })).toThrow(RangeError);
  });
});

describe("rascunhos e mencoes", () => {
  it("valida texto do rascunho e respeita o limite do LinkedIn", () => {
    expect(validateDraftText("  Ola mundo  ")).toBe("Ola mundo");
    expect(() => validateDraftText("   ")).toThrow(RangeError);
    expect(() => validateDraftText("a".repeat(MAX_POST_LENGTH + 1))).toThrow(RangeError);
  });

  it("formata previa com quebra de linha visivel e recusa se nao couber", () => {
    const short = { account: "Conta", text: "linha 1\nlinha 2", warnings: [] };
    expect(formatApprovalMessage(short)).toBe("Conta: Conta | Texto: linha 1 ⏎ linha 2");
    const long = { ...short, text: "a".repeat(MAX_ELICIT_MESSAGE_LENGTH) };
    expect(() => formatApprovalMessage(long)).toThrow(RangeError);
  });

  it("gera hash estavel preso a conta e ao texto", async () => {
    const a = await approvalHash("conta-1", "texto");
    const b = await approvalHash("conta-1", "texto");
    const c = await approvalHash("conta-2", "texto");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(await approvalHash("conta-1", "texto", "comentario")).not.toBe(a);
  });

  it("detecta rascunho expirado apos 7 dias", () => {
    const now = 1_000_000;
    const draft = {
      id: "d1",
      text: "x",
      accountId: "c1",
      idempotencyKey: "k1",
      status: "pendente" as const,
      createdAt: now,
      expiresAt: now + DRAFT_TTL_MS,
    };
    expect(isDraftExpired(draft, now + DRAFT_TTL_MS - 1)).toBe(false);
    expect(isDraftExpired(draft, now + DRAFT_TTL_MS)).toBe(true);
  });

  it("decodifica link de mencao uma vez e recusa codificacao dupla ou http", () => {
    expect(validateMentionUrl("https://www.linkedin.com/company/marca%C2%AE/?trk=abc#topo")).toBe(
      "https://www.linkedin.com/company/marca®/",
    );
    expect(() => validateMentionUrl("https://www.linkedin.com/company/marca%25C2%25AE/")).toThrow(RangeError);
    expect(() => validateMentionUrl("http://www.linkedin.com/company/marca/")).toThrow(RangeError);
  });

  it("acha marcacoes por link e recusa as escritas a mao", () => {
    const url = "https://www.linkedin.com/in/alguem/";
    expect(findMentions(`oi @[${url}]`)).toEqual([{ token: `@[${url}]`, url }]);
    expect(() => findMentions("@[Alguem](urn:li:person:1)")).toThrow(RangeError);
    expect(() => findMentions("@[Alguem]")).toThrow(RangeError);
  });

  it("aponta caracteres reservados, sem contar hashtag", () => {
    expect(reservedCharacters("a (b) c_d #nuvem")).toEqual(["(", ")", "_"]);
    expect(reservedCharacters("item # 1")).toEqual(["#"]);
  });
});
