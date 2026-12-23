import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { decrypt, encrypt, sha256, sign, verify } from "../src/auth/crypto";
import { guard } from "../src/auth/guard";
import {
  CODEX_CIMD,
  call,
  claudeToken,
  codexAuthorize,
  cookiesOf,
  fake,
  form,
  locationOf,
  loginAsClaude,
  mcp,
  ORIGIN,
  PABLO,
  seen,
  stubOf,
  toolText,
  webLogin,
} from "./harness";

describe("cifragem", () => {
  const key = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
  const other = "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=";
  it("so abre com o mesmo dono", async () => {
    const sealed = await encrypt(key, "pessoa-a", "segredo");
    expect(sealed).not.toContain("segredo");
    expect(await decrypt({ current: key }, "pessoa-a", sealed)).toEqual({ plain: "segredo", stale: false });
    await expect(decrypt({ current: key }, "pessoa-b", sealed)).rejects.toThrow();
  });
  it("troca de chave: a anterior ainda abre e pede para cifrar de novo", async () => {
    const sealed = await encrypt(key, "pessoa-a", "segredo");
    expect(await decrypt({ current: other, previous: key }, "pessoa-a", sealed)).toEqual({
      plain: "segredo",
      stale: true,
    });
    await expect(decrypt({ current: other }, "pessoa-a", sealed)).rejects.toThrow("chave desconhecida");
  });
  it("recusa cookie alterado, vencido ou de outro uso", async () => {
    const secret = "test-session-secret-with-32-chars!!";
    const good = await sign(secret, "session", { userId: "1" }, 60);
    expect(await verify(secret, "session", good)).toMatchObject({ userId: "1" });
    expect(await verify(secret, "login", good)).toBeNull();
    expect(await verify(secret, "session", `x${good}`)).toBeNull();
    expect(await verify(secret, "session", await sign(secret, "session", {}, -1))).toBeNull();
  });
});

describe("login do Claude no nosso servidor", () => {
  it("recusa /mcp sem token e aponta onde fazer login", async () => {
    const response = await call("/mcp", { method: "POST", body: "{}" });
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toContain("resource_metadata");
  });

  it("entrega um token que usa as ferramentas", async () => {
    const token = await claudeToken();
    const tools = (await mcp(token, "tools/list")).result.tools.map((t: { name: string }) => t.name);
    expect(tools).toEqual([
      "conexoes",
      "resumo_do_periodo",
      "serie_diaria",
      "salvar_post",
      "listar_posts",
      "remover_post",
      "desempenho_post",
      "comparar_posts",
      "classificar_post",
      "o_que_funciona",
      "decidir_caracteristica",
      "iniciar_teste",
      "acompanhar_teste",
      "encerrar_teste",
      "preferencias",
      "meu_perfil",
      "exportar_perfil",
      "atualizar_perfil",
      "revisar_texto",
      "registrar_correcao",
      "minhas_correcoes",
      "resolver_correcao",
      "ensaio_formulario",
      "preparar_post",
      "publicar_post",
      "estado_da_publicacao",
      "listar_agendados",
      "alterar_agendamento",
      "cancelar_agendamento",
      "enviar_midia",
      "link_de_envio",
      "tentar_de_novo",
      "editar_post",
      "apagar_post",
      "importar_post",
      "quando_postar",
      "listar_comentarios",
      "comentar",
      "curtir",
      "apagar_comentario",
      "listar_respostas_automaticas",
      "criar_resposta_automatica",
      "alterar_resposta_automatica",
      "pausar_resposta_automatica",
      "apagar_resposta_automatica",
      "metricas_da_pagina",
      "publico_da_pagina",
      "ver_reacoes",
      "seguidores_de_empresa",
    ]);
    expect(await toolText(token, "conexoes")).toContain('"usuario": "tester"');
  });

  it("recusa outra pessoa, revoga o token dela e mostra o id para liberar", async () => {
    fake.zernioUser = "outra-pessoa";
    const { callback } = await loginAsClaude();
    expect(callback.status).toBe(403);
    expect(callback.headers.get("Location")).toBeNull();
    expect(await callback.text()).toContain("outra-pessoa");
    expect(seen.some((r) => r.url.endsWith("/api/oauth/revoke") && r.body.includes("zer-refresh"))).toBe(true);
    expect(await stubOf("outra-pessoa").connected()).toBe(false);
  });
});

describe("protecoes do /mcp", () => {
  const post = (headers: Record<string, string>) => call("/mcp", { method: "POST", body: "{}", headers });

  it("recusa Origin de outro site, mesmo com token valido", async () => {
    const token = await claudeToken();
    for (const origin of ["https://atacante.example", "null"]) {
      const response = await post({ Authorization: `Bearer ${token}`, Origin: origin });
      expect(response.status).toBe(403);
    }
    expect((await post({ Origin: ORIGIN })).status).toBe(401);
  });

  it("recusa token que este servidor nao emitiu", async () => {
    const response = await post({ Authorization: "Bearer token-de-outro-servidor" });
    expect(response.status).toBe(401);
  });

  it("nao emite token para o recurso de outro servidor", async () => {
    const registered = (await (
      await call("/oauth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: "x",
          redirect_uris: ["http://localhost:3000/callback"],
          token_endpoint_auth_method: "none",
        }),
      })
    ).json()) as { client_id: string };
    const query = new URLSearchParams({
      response_type: "code",
      client_id: registered.client_id,
      redirect_uri: "http://localhost:3000/callback",
      state: "abc",
      scope: "mcp:read",
      resource: "https://outro.example/mcp",
      code_challenge: await sha256("v".repeat(64)),
      code_challenge_method: "S256",
    });
    const response = await call(`/authorize?${query}`);
    expect(await response.text()).not.toContain('name="handle"');
    expect(response.headers.get("Location")).toContain("error=invalid_target");
  });

  it("devolve o iss do servidor no retorno do login", async () => {
    const { callback } = await loginAsClaude();
    expect(locationOf(callback).searchParams.get("iss")).toBe(ORIGIN);
    const metadata = (await (await call("/.well-known/oauth-authorization-server")).json()) as Record<string, unknown>;
    expect(metadata.authorization_response_iss_parameter_supported).toBe(true);
  });
});

describe("login pelo Zernio", () => {
  it("pede so leitura, com PKCE e sem audiencia de outro servidor", async () => {
    const { zernio } = await loginAsClaude();
    expect(zernio.searchParams.get("scope")).toBe("accounts:read analytics:read");
    expect(zernio.searchParams.get("code_challenge_method")).toBe("S256");
    expect(zernio.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/callback`);
    expect(zernio.searchParams.has("resource")).toBe(false);
    const exchange = seen.find((r) => r.url.endsWith("/api/oauth/token"));
    expect(exchange?.body).toContain("code_verifier=");
  });

  it("um login so ja conecta, e o token fica cifrado", async () => {
    const token = await claudeToken();
    await runInDurableObject(stubOf(PABLO), async (_, state) => {
      const stored = await state.storage.get<string>("zernio:tokens");
      expect(stored).toBeDefined();
      expect(stored).not.toContain("zer-access");
    });
    expect(await toolText(token, "conexoes")).toContain('"zernio": "conectado"');
  });

  it("recusa state errado e POST sem csrf", async () => {
    const start = await call("/conexoes");
    const wrong = await call("/callback?code=zer-code&state=outro", { headers: { Cookie: cookiesOf(start) } });
    expect(wrong.status).toBe(400);
    const { session } = await webLogin();
    const noCsrf = await call("/conexoes/zernio/desconectar", form({ csrf: "x" }, session));
    expect(noCsrf.status).toBe(403);
  });

  it("desconectar revoga, apaga e encerra a sessao", async () => {
    const { session, csrf } = await webLogin();
    const done = await call("/conexoes/zernio/desconectar", form({ csrf }, session));
    expect(done.headers.getSetCookie().join()).toContain("local-si-session=;");
    expect(seen.some((r) => r.url.endsWith("/api/oauth/revoke") && r.body.includes("zer-refresh"))).toBe(true);
    expect(await stubOf(PABLO).connected()).toBe(false);
  });
});

describe("cookie de login", () => {
  const stateOf = (response: Response) => locationOf(response).searchParams.get("state");

  it("duas tentativas abertas nao se atropelam", async () => {
    const first = await call("/conexoes");
    const second = await call("/conexoes");
    const jar = `${cookiesOf(first)}; ${cookiesOf(second)}`;
    const back = await call(`/callback?code=zer-code&state=${stateOf(first)}`, { headers: { Cookie: jar } });
    expect(back.status).toBe(302);
  });

  it("sem o cookie, explica em portugues o que fazer", async () => {
    const start = await call("/conexoes");
    const back = await call(`/callback?code=zer-code&state=${stateOf(start)}`);
    expect(back.status).toBe(400);
    const html = await back.text();
    expect(html).toContain(`${ORIGIN}/conexoes`);
    expect(html).not.toContain("not started in this browser");
  });

  it("aberto por outro endereco, manda para o endereco certo antes do login", async () => {
    const response = await exports.default.fetch(new Request("http://127.0.0.1:8788/conexoes", { redirect: "manual" }));
    expect(response.headers.get("Location")).toBe(`${ORIGIN}/conexoes`);
  });
});

describe("ferramentas de metricas", () => {
  const SHARE = "urn:li:share:7540128000000000001";

  const run = async (token: string, name: string, args: object = {}) =>
    (await mcp(token, "tools/call", { name, arguments: args })).result;

  it("sem Zernio conectado, diz onde conectar", async () => {
    const token = await claudeToken();
    await stubOf(PABLO).disconnect();
    const result = await run(token, "resumo_do_periodo", { inicio: "2026-12-14", fim: "2026-12-15" });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain("/conexoes");
  });

  it("salva sem metricas e soma os posts do periodo no resumo", async () => {
    const token = await claudeToken();
    await run(token, "salvar_post", { post: SHARE, apelido: "lancamento", publicado_em: "2026-12-14" });
    const resumo = (await run(token, "resumo_do_periodo", { inicio: "2026-12-14", fim: "2026-12-15" }))
      .structuredContent;
    expect(resumo).toMatchObject({
      totais: { impressions: 30, reach: 20 },
      seguidores: { noFim: 102, saldo: 5 },
      postsSalvosNoPeriodo: { quantos: 1, cliques: 1, visitasAoPerfil: 4 },
    });
    const stub = env.CONNECTIONS.get(env.CONNECTIONS.idFromName(`zernio-${PABLO}`));
    expect(await stub.listPosts()).toEqual([
      { urn: SHARE, origin: "link", nickname: "lancamento", publishedAt: "2026-12-14" },
    ]);
    // so leitura: nada alem de GET na API do Zernio
    expect(
      seen.filter((r) => r.url.includes("api.zernio.com/v2/")).every((r) => r.authorization === "Bearer zer-access"),
    ).toBe(true);
  });

  it("converte clicks 0 de post pessoal em null nas ferramentas de post e no resumo", async () => {
    const personalShare = "urn:li:share:7540128000000000002";
    const token = await claudeToken();
    try {
      await run(token, "salvar_post", { post: personalShare, apelido: "pessoal", publicado_em: "2026-12-10" });
      const single = (await run(token, "desempenho_post", { post: personalShare })).structuredContent;
      expect(single).toMatchObject({ post: { urn: personalShare, metricas: { clicks: null, profileViews: 4 } } });
      const compared = (await run(token, "comparar_posts", { posts: [personalShare] })).structuredContent;
      expect(compared).toMatchObject({ posts: [{ urn: personalShare, metricas: { clicks: null, profileViews: 4 } }] });
      const resumo = (await run(token, "resumo_do_periodo", { inicio: "2026-12-10", fim: "2026-12-11" }))
        .structuredContent;
      expect(resumo).toMatchObject({
        postsSalvosNoPeriodo: { quantos: 1, somados: 1, cliques: null, visitasAoPerfil: 4 },
      });
    } finally {
      await run(token, "remover_post", { post: personalShare });
    }
  });

  it("compara por apelido", async () => {
    const token = await claudeToken();
    await run(token, "remover_post", { post: SHARE }); // o armazenamento vale entre os testes
    await run(token, "salvar_post", { post: SHARE, apelido: "lancamento" });
    const compared = (await run(token, "comparar_posts", { posts: ["lancamento"] })).structuredContent;
    expect(compared).toMatchObject({ posts: [{ urn: SHARE, dataEstimada: true, metricas: { impressions: 50 } }] });
  });

  it("resolve o lnkd.in lendo só o redirecionamento, sem abrir o LinkedIn", async () => {
    const token = await claudeToken();
    await run(token, "remover_post", { post: SHARE });
    const saved = await run(token, "salvar_post", { post: "Veja: https://lnkd.in/p/bom?x=1", apelido: "curto" });
    expect(saved.structuredContent).toMatchObject({ salvo: { urn: SHARE } });
    const measured = await run(token, "desempenho_post", { post: "https://lnkd.in/p/bom" });
    expect(measured.structuredContent).toMatchObject({ post: { urn: SHARE, apelido: "curto" } });
    expect(seen.filter((r) => r.url.includes("lnkd.in")).map((r) => r.url)).toEqual([
      "https://lnkd.in/p/bom",
      "https://lnkd.in/p/bom",
    ]);
    expect(seen.some((r) => new URL(r.url).host.endsWith("linkedin.com"))).toBe(false);
  });

  it("recusa link curto sem share, para outro site ou sem redirecionamento", async () => {
    const token = await claudeToken();
    for (const path of ["atividade", "fora", "nada"]) {
      const result = await run(token, "desempenho_post", { post: `https://lnkd.in/p/${path}` });
      expect(result.isError).toBe(true);
    }
    await run(token, "desempenho_post", { post: "https://lnkd.in.atacante.example/p/bom" });
    expect(seen.some((r) => new URL(r.url).host.includes("atacante"))).toBe(false);
  });

  it("serie diaria deixa dia sem dado como nulo e valida o periodo", async () => {
    const token = await claudeToken();
    const serie = (await run(token, "serie_diaria", { inicio: "2026-12-14", fim: "2026-12-16" })).structuredContent;
    // o saldo do primeiro dia usa a véspera; sem número num dos dois dias, fica nulo
    expect(serie).toMatchObject({
      dias: [
        { impressoes: 10, seguidores: 100, saldoDeSeguidores: 3 },
        { impressoes: null, seguidores: 102, saldoDeSeguidores: 2 },
        { impressoes: null, seguidores: null, saldoDeSeguidores: null },
      ],
    });
    const long = await run(token, "serie_diaria", { inicio: "2026-11-01", fim: "2026-12-15", alcance: true });
    expect(long.isError).toBe(true);
  });

  it("erro do Zernio chega com o codigo, sem o corpo da resposta", async () => {
    const token = await claudeToken();
    fake.zernioFails = true;
    const result = await run(token, "serie_diaria", { inicio: "2026-12-14", fim: "2026-12-15" });
    expect(result.content[0]?.text).toContain("400 (unknown_field: metrics)");
    expect(result.content[0]?.text).not.toContain("segredo-no-corpo");
  });

  it("para no limite de leituras por hora", async () => {
    const stub = env.CONNECTIONS.get(env.CONNECTIONS.idFromName("limite"));
    for (let i = 0; i < 100; i++) expect(await stub.reserveRead()).toBe(true);
    expect(await stub.reserveRead()).toBe(false);
  });
});

describe("preferencias", () => {
  const run = async (token: string, name: string, args: object = {}) =>
    (await mcp(token, "tools/call", { name, arguments: args })).result;

  it("sincroniza leitura e escrita entre a ferramenta MCP e a pagina /conexoes", async () => {
    const token = await claudeToken();
    const initial = (await run(token, "preferencias")).structuredContent;
    expect(initial).toMatchObject({
      preferencias: { fuso: "America/Sao_Paulo", idioma: "pt-BR", tomDeEscrita: null },
      atualizado: false,
    });

    const updated = (await run(token, "preferencias", { fuso: "America/Sao_Paulo", tom_de_escrita: "direto" }))
      .structuredContent;
    expect(updated).toMatchObject({
      preferencias: { fuso: "America/Sao_Paulo", idioma: "pt-BR", tomDeEscrita: "direto" },
      atualizado: true,
    });

    const { session, csrf } = await webLogin();
    const html = await (await call("/conexoes", { headers: { Cookie: session } })).text();
    expect(html).toContain('value="America/Sao_Paulo"');
    expect(html).toContain('value="direto"');

    const saved = await call(
      "/conexoes/preferencias",
      form({ csrf, fuso: "UTC", idioma: "en-US", tom_de_escrita: "" }, session),
    );
    expect(saved.status).toBe(302);
    expect(saved.headers.get("Location")).toBe(`${ORIGIN}/conexoes?salvo=1`);

    const savedHtml = await (await call("/conexoes?salvo=1", { headers: { Cookie: session } })).text();
    expect(savedHtml).toContain("Preferências salvas.");

    const reread = (await run(token, "preferencias")).structuredContent;
    expect(reread).toMatchObject({
      preferencias: { fuso: "UTC", idioma: "en-US", tomDeEscrita: null },
      atualizado: false,
    });
  });

  it("recusa POST sem csrf e valida fuso invalido nos dois canais", async () => {
    const token = await claudeToken();
    const badTool = await run(token, "preferencias", { fuso: "Mars/Olympus" });
    expect(badTool.isError).toBe(true);

    const { session, csrf } = await webLogin();
    const noCsrf = await call("/conexoes/preferencias", form({ csrf: "x", fuso: "UTC", idioma: "pt-BR" }, session));
    expect(noCsrf.status).toBe(403);

    const badForm = await call(
      "/conexoes/preferencias",
      form({ csrf, fuso: "Mars/Olympus", idioma: "pt-BR", tom_de_escrita: "" }, session),
    );
    expect(badForm.status).toBe(400);
  });
});

describe("login do Codex", () => {
  it("com registro dinamico (DCR), aceita qualquer porta em 127.0.0.1", async () => {
    const registered = (await (
      await call("/oauth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: "Codex",
          redirect_uris: ["http://127.0.0.1:41000/callback"],
          token_endpoint_auth_method: "none",
        }),
      })
    ).json()) as { client_id: string };
    expect(await (await codexAuthorize(registered.client_id)).text()).toContain('name="handle"');
  });

  // vem antes do caso com sucesso: depois dele o documento fica em cache
  it("com CIMD fora do ar, diz o motivo e o caminho alternativo", async () => {
    fake.codexStatus = 403;
    const response = await codexAuthorize(CODEX_CIMD);
    expect(response.status).toBe(400);
    const html = await response.text();
    expect(html).toContain("HTTP 403");
    expect(html).toContain("--oauth-client-registration dcr");
  });

  it("com o documento CIMD acessivel, mostra o consentimento", async () => {
    expect(await (await codexAuthorize(CODEX_CIMD)).text()).toContain('name="handle"');
  });
});

describe("proteções do servidor publicado", () => {
  const PROD = "https://social-insight.exemplo.workers.dev";
  const call = (url: string, publicUrl: string, headers: Record<string, string> = {}) =>
    guard(new Request(url, { headers }), { ...env, PUBLIC_URL: publicUrl });

  it("só atende pelo endereço publicado, em https", async () => {
    expect(await call(`${PROD}/mcp`, PROD)).toBeUndefined();
    expect((await call("http://social-insight.exemplo.workers.dev/mcp", PROD))?.status).toBe(404);
    expect((await call("https://outro.exemplo.workers.dev/mcp", PROD))?.status).toBe(404);
  });

  it("sem PUBLIC_URL válida não atende", async () => {
    expect((await call(`${PROD}/mcp`, ""))?.status).toBe(500);
    expect((await call(`${PROD}/mcp`, "http://social-insight.exemplo.workers.dev"))?.status).toBe(500);
  });

  it("limita as rotas de login por IP e não as ferramentas", async () => {
    const from = { "CF-Connecting-IP": "203.0.113.7" };
    const statuses: number[] = [];
    for (let i = 0; i < 40; i++) statuses.push((await call(`${PROD}/oauth/register`, PROD, from))?.status ?? 200);
    expect(statuses[0]).toBe(200);
    expect(statuses).toContain(429);
    expect(await call(`${PROD}/mcp`, PROD, from)).toBeUndefined();
    expect(await call(`${PROD}/oauth/register`, PROD, { "CF-Connecting-IP": "203.0.113.8" })).toBeUndefined();
  });
});
