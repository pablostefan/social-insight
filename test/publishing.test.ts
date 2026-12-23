import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { beforeEach, describe, expect, it } from "vitest";
import { ZERNIO_SCOPES, ZERNIO_WRITE_SCOPES } from "../src/zernio/oauth";
import { COMPANY_MENTION, publishing, URN } from "./fake-zernio-publish";
import {
  call,
  claudeToken,
  cookiesOf,
  form,
  locationOf,
  loginAsClaude,
  ORIGIN,
  PABLO,
  seen,
  stubOf,
  toolText,
  webLogin,
} from "./harness";

type Answer = { action: "accept" | "decline" | "cancel"; content?: Record<string, string> };
type Result = { isError?: boolean; content: { text: string }[]; structuredContent?: Record<string, unknown> };
const APPROVE: Answer = { action: "accept", content: { decisao: "Publicar" } };
const forms: string[] = [];

async function connect(answer: Answer | null = APPROVE) {
  const token = await claudeToken();
  const client = new Client(
    { name: "cliente-teste", version: "0.1.0" },
    { capabilities: answer ? { elicitation: { form: {} } } : {}, versionNegotiation: { mode: "auto" } },
  );
  if (answer)
    client.setRequestHandler("elicitation/create", async (request) => {
      forms.push((request.params as { message: string }).message);
      return answer;
    });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
      fetch: (input, init) => exports.default.fetch(new Request(input, init)),
    }),
  );
  const run = async (name: string, args: Record<string, unknown> = {}) =>
    (await client.callTool({ name, arguments: args })) as Result;
  const prepare = async (args: Record<string, unknown>) => {
    const result = await run("preparar_post", args);
    return (result.structuredContent as { rascunho: { id: string } }).rascunho.id;
  };
  return { run, prepare };
}

const textOf = (result: Result) => result.content[0]?.text ?? "";

async function enableWrite() {
  const { session, csrf } = await webLogin();
  const start = await call("/conexoes/publicacao/ativar", form({ csrf }, session));
  const state = locationOf(start).searchParams.get("state");
  const back = await call(`/callback?code=zer-code&state=${state}`, { headers: { Cookie: cookiesOf(start) } });
  return { session: cookiesOf(back), csrf };
}

beforeEach(async () => {
  forms.length = 0;
  await runInDurableObject(stubOf(PABLO), async (_instance, state) => {
    await state.storage.deleteAll();
  });
});

describe("formulario de ensaio", () => {
  it("só aprova com aceitar + Publicar e nunca publica", async () => {
    const cases: [Answer, boolean][] = [
      [APPROVE, true],
      [{ action: "accept", content: { decisao: "Não publicar" } }, false],
      [{ action: "decline" }, false],
      [{ action: "cancel" }, false],
    ];
    for (const [answer, aprovado] of cases) {
      const { run } = await connect(answer);
      const out = await run("ensaio_formulario", { texto: "Linha 1\nLinha 2" });
      expect(out.structuredContent).toMatchObject({ suportado: true, aprovado, publicou: false });
    }
    const { run } = await connect(null);
    expect((await run("ensaio_formulario")).structuredContent).toMatchObject({ suportado: false });
    expect(publishing.attempts).toHaveLength(0);
  });
});

describe("publicar pelo contrato v2", () => {
  it("sem publicação ativada guarda o rascunho e não publica", async () => {
    const { run, prepare } = await connect();
    const id = await prepare({ texto: "Post de teste" });
    expect((await run("publicar_post", { rascunho: id })).isError).toBe(true);
    expect(publishing.validations).toHaveLength(0);
    expect(publishing.attempts).toHaveLength(0);
  });

  it("recusa texto longo demais antes de qualquer chamada", async () => {
    const { run } = await connect();
    expect((await run("preparar_post", { texto: "a".repeat(3001) })).isError).toBe(true);
  });

  it("valida, pede o formulário, publica e acha o post", async () => {
    await enableWrite();
    const { run, prepare } = await connect();
    const id = await prepare({ texto: "Publicacao real\nSegunda linha", primeiro_comentario: "O link vai aqui" });
    expect(publishing.validations).toHaveLength(1);

    const sent = await run("publicar_post", { rascunho: id });
    expect(sent.structuredContent).toMatchObject({ publicado: false, status: "enviando" });
    expect(forms[0]).toBe(
      "Conta: Conta de Teste | Texto: Publicacao real ⏎ Segunda linha | Primeiro comentário: O link vai aqui",
    );
    expect(publishing.posts[0]?.body).toEqual({
      content: "Publicacao real\nSegunda linha",
      platforms: [{ platform: "linkedin", accountId: "conta-1", platformOptions: { firstComment: "O link vai aqui" } }],
      publishNow: true,
    });

    const status = await run("estado_da_publicacao", { rascunho: id });
    expect(status.structuredContent).toMatchObject({ status: "publicado", postUrn: URN });
    expect(await stubOf(PABLO).listPosts()).toMatchObject([{ urn: URN, origin: "zernio" }]);

    const again = await run("publicar_post", { rascunho: id });
    expect(again.structuredContent).toMatchObject({ jaPublicado: true });
    expect(publishing.attempts).toHaveLength(1);
  });

  it("cancelar o formulário não publica", async () => {
    await enableWrite();
    const { run, prepare } = await connect({ action: "cancel" });
    const out = await run("publicar_post", { rascunho: await prepare({ texto: "Nada" }) });
    expect(out.structuredContent).toMatchObject({ publicado: false, acao: "cancel" });
    expect(publishing.attempts).toHaveLength(0);
  });

  it("não grava rascunho que a validação recusa", async () => {
    await enableWrite();
    publishing.issues = [{ severity: "error", code: "too_long", message: "texto longo demais" }];
    const { run } = await connect();
    const out = await run("preparar_post", { texto: "Recusado" });
    expect(textOf(out)).toContain("texto longo demais");
    const drafts = await runInDurableObject(
      stubOf(PABLO),
      async (_instance, state) => (await state.storage.list({ prefix: "draft:" })).size,
    );
    expect(drafts).toBe(0);
  });

  it("recusa de verdade devolve o rascunho e não gasta a cota", async () => {
    await enableWrite();
    const { run, prepare } = await connect();
    const id = await prepare({ texto: "Recusa" });
    publishing.failWith = 422;
    for (let i = 0; i < 4; i++) expect(textOf(await run("publicar_post", { rascunho: id }))).toContain("recusou");
    publishing.failWith = 0;
    expect((await run("publicar_post", { rascunho: id })).isError).toBeFalsy();
  });

  it("sem resposta certa, reenvia com a mesma chave e sem duplicar", async () => {
    await enableWrite();
    const { run, prepare } = await connect();
    const id = await prepare({ texto: "Instavel" });
    publishing.failWith = 500;
    expect(textOf(await run("publicar_post", { rascunho: id }))).toContain("incerto");
    publishing.failWith = 0;
    expect((await run("publicar_post", { rascunho: id })).isError).toBeFalsy();
    expect(new Set(publishing.attempts.map((a) => a.key)).size).toBe(1);
    expect(publishing.posts).toHaveLength(1);
  });

  it("recusa no reenvio não troca a chave nem volta a pendente", async () => {
    await enableWrite();
    const { run, prepare } = await connect();
    const id = await prepare({ texto: "Talvez publicado" });
    publishing.failWith = 500;
    await run("publicar_post", { rascunho: id });
    publishing.failWith = 429;
    expect(textOf(await run("publicar_post", { rascunho: id }))).toContain("incerto");
    publishing.failWith = 0;
    await run("publicar_post", { rascunho: id });
    expect(new Set(publishing.attempts.map((a) => a.key)).size).toBe(1);
  });

  it("recusa controles que mudariam a leitura no formulário", async () => {
    const { run } = await connect();
    for (const texto of ["oi \u202e ahcaf", "linha\u2028outra", "bip\u0007"])
      expect((await run("preparar_post", { texto })).isError).toBe(true);
  });

  it("grava a falha do LinkedIn", async () => {
    await enableWrite();
    const { run, prepare } = await connect();
    const id = await prepare({ texto: "Vai falhar" });
    await run("publicar_post", { rascunho: id });
    publishing.legStatus = "failed";
    const status = await run("estado_da_publicacao", { rascunho: id });
    expect(status.structuredContent).toMatchObject({ status: "falhou", erro: "recusado pelo LinkedIn" });
    publishing.legStatus = "published";
    expect((await run("publicar_post", { rascunho: id })).isError).toBe(true);
  });

  it("para na quarta publicação do dia", async () => {
    await enableWrite();
    const { run, prepare } = await connect();
    for (const n of [1, 2, 3]) await run("publicar_post", { rascunho: await prepare({ texto: `Post ${n}` }) });
    const fourth = await run("publicar_post", { rascunho: await prepare({ texto: "Quarto" }) });
    expect(textOf(fourth)).toContain("Limite diário");
  });
});

describe("marcações", () => {
  const COMPANY = "https://www.linkedin.com/company/marca%C2%AE/?trk=x";

  it("troca o link pelo nome devolvido pelo LinkedIn e mostra o nome no formulário", async () => {
    await enableWrite();
    const { run, prepare } = await connect();
    const id = await prepare({ texto: `Obrigado @[${COMPANY}]`, primeiro_comentario: `Veja @[${COMPANY}]` });
    await run("publicar_post", { rascunho: id });
    expect(forms[0]).toContain("Texto: Obrigado @Marca® | Primeiro comentário: Veja @Marca®");
    expect(publishing.posts[0]?.body.content).toBe(`Obrigado ${COMPANY_MENTION}`);
    const looked = new URL(seen.find((r) => r.url.includes("profile-lookups"))?.url ?? "");
    expect(looked.searchParams.get("url")).toBe("https://www.linkedin.com/company/marca®/");
  });

  it("recusa nome deduzido, marcação escrita à mão e link de fora", async () => {
    const { run } = await connect();
    for (const texto of [
      "@[Fulano](urn:li:person:1)",
      "@[https://exemplo.com/company/x]",
      "@[https://www.linkedin.com/feed/]",
    ])
      expect((await run("preparar_post", { texto })).isError).toBe(true);
    publishing.lookupWarning = "nome deduzido do link";
    expect(textOf(await run("preparar_post", { texto: `@[${COMPANY}]` }))).toContain("deduzido");
  });

  it("avisa sobre caracteres reservados ainda não testados", async () => {
    await enableWrite();
    const { run, prepare } = await connect();
    await run("publicar_post", { rascunho: await prepare({ texto: "Custo (baixo) #cloud" }) });
    expect(forms[0]).toContain("ATENÇÃO");
    expect(forms[0]).toMatch(/: \( \)$/);
  });
});

describe("permissão de publicar", () => {
  const scopeOf = (response: Response) => locationOf(response).searchParams.get("scope") ?? "";

  it("entrar de novo não rebaixa quem ativou; desativar volta à leitura", async () => {
    const { session, csrf } = await enableWrite();
    const fromProgram = await loginAsClaude();
    expect(fromProgram.zernio.searchParams.get("scope")).toContain("posts:write");
    expect(scopeOf(await call("/conexoes"))).toContain("posts:write");
    expect(await toolText(await claudeToken(), "conexoes")).toContain('"publicacao": "ativa"');

    await call("/conexoes/publicacao/desativar", form({ csrf }, session));
    expect(scopeOf(await call("/conexoes"))).not.toContain("posts:write");
  });

  it("renovar o token não revoga o anterior; subir para escrita revoga o de leitura", async () => {
    await webLogin();
    seen.length = 0;
    await stubOf(PABLO).save({ access_token: "a1", refresh_token: "r1", expires_in: 1, clientScope: undefined });
    await stubOf(PABLO).accessToken();
    const revoked = () => seen.filter((r) => r.url.includes("/revoke")).map((r) => r.body);
    expect(revoked().join()).not.toContain("token=r1");

    await enableWrite();
    expect(revoked().length).toBeGreaterThan(0);
  });

  it("login começado antes de ativar ou desativar não muda a permissão", async () => {
    const stub = stubOf(PABLO);
    const token = (name: string, scope: string, startedAt: number) => ({
      access_token: name,
      refresh_token: `r-${name}`,
      expires_in: 3600,
      scope,
      clientScope: scope,
      startedAt,
    });
    const before = Date.now() - 1000;
    await stub.save(token("w", ZERNIO_WRITE_SCOPES, Date.now()));
    await stub.save(token("old-read", ZERNIO_SCOPES, before));
    expect(await stub.publishingEnabled()).toBe(true);
    await stub.disconnect();
    await stub.save(token("old-write", ZERNIO_WRITE_SCOPES, before));
    expect(await stub.publishingEnabled()).toBe(false);
  });

  it("o consentimento diz quando o app poderá publicar", async () => {
    const consent = async () => {
      const registered = (await (
        await call("/oauth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ redirect_uris: ["http://localhost:3000/cb"], token_endpoint_auth_method: "none" }),
        })
      ).json()) as { client_id: string };
      const query = new URLSearchParams({
        response_type: "code",
        client_id: registered.client_id,
        redirect_uri: "http://localhost:3000/cb",
        scope: "mcp:read",
        code_challenge: "x".repeat(43),
        code_challenge_method: "S256",
      });
      return (await call(`/authorize?${query}`)).text();
    };
    expect(await consent()).toContain("Se você ativar a publicação");
    await enableWrite();
    expect(await consent()).toContain("publicar posts de texto");
  });
});
