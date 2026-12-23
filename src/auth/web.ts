import { AuthorizationError, CimdFetchError, type OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import type { Connections } from "../connections";
import {
  MAX_LANGUAGE_LENGTH,
  MAX_TIMEZONE_LENGTH,
  MAX_TONE_LENGTH,
  mergePreferences,
  type Preferences,
} from "../domain/preferences";
import { allowedUserId, type Env, type Props } from "../env";
import { ZERNIO_COMMENT_SCOPES, ZERNIO_SCOPES, ZERNIO_WRITE_SCOPES } from "../zernio/oauth";
import { randomToken, sha256, sign, verify } from "./crypto";
import { cookie, escapeHtml, page, readCookie, redirect } from "./http";
import { listPrograms, type Program, programsSection, revokeAllPrograms } from "./programs";
import { type Identity, revokeZernio, zernioAuthorizeUrl, zernioLogin } from "./zernio";

const SESSION = "__Host-si-session";
const LOGIN = "__Host-si-login";
/** Um cookie por tentativa: abrir o login duas vezes não apaga o da primeira. */
const loginCookie = (state: string) => `${LOGIN}-${state.slice(0, 16)}`;
type Session = { userId: string; login: string };
type Login = { state: string; verifier: string; scope?: string; startedAt?: number };
type WebEnv = Env & { OAUTH_PROVIDER: OAuthHelpers };

const session = (request: Request, env: Env) =>
  verify<Session>(env.SESSION_SECRET, "session", readCookie(request, SESSION));

const csrfFor = async (env: Env, user: Session) => sha256(`csrf:${env.SESSION_SECRET}:${user.userId}`);

const connectionsOf = (env: Env, userId: string) => env.CONNECTIONS.get(env.CONNECTIONS.idFromName(userId));

const wantsPublishing = (env: Env) => connectionsOf(env, allowedUserId(env)).wantsPublishing();

/** Quem ativou a publicação ou os comentários continua com eles ao entrar de novo, por qualquer caminho. */
async function loginScope(env: Env) {
  if (await connectionsOf(env, allowedUserId(env)).wantsComments()) return ZERNIO_COMMENT_SCOPES;
  return (await wantsPublishing(env)) ? ZERNIO_WRITE_SCOPES : ZERNIO_SCOPES;
}

const lostCookie = (env: Env) =>
  `<p>O navegador não devolveu o cookie deste login, ou o login passou de 10 minutos.</p>
<p>Abra <a href="${escapeHtml(env.PUBLIC_URL)}/conexoes">${escapeHtml(env.PUBLIC_URL)}/conexoes</a> e entre de novo,
no mesmo navegador. Se o login começou em um programa (Claude, Codex ou Antigravity), comece de novo por ele.</p>`;

/** O programa se apresentou por um endereço (CIMD) que este servidor não conseguiu ler. */
const unverifiedApp = (error: InstanceType<typeof CimdFetchError>) =>
  `<p>Não foi possível verificar o app: o documento que o identifica não pôde ser lido.</p>
<p>Motivo: <code>${escapeHtml(error.detail)}</code></p>
<p>No Codex, entre com <code>codex mcp login social-insight --oauth-client-registration dcr</code>.</p>`;

const routes: Record<string, (request: Request, env: WebEnv) => Promise<Response>> = {
  "GET /authorize": showConsent,
  "POST /authorize": answerConsent,
  "GET /conexoes": showConnections,
  "POST /conexoes/preferencias": savePreferences,
  "POST /conexoes/publicacao/ativar": enablePublishing,
  "POST /conexoes/comentarios/ativar": enableComments,
  "POST /conexoes/publicacao/desativar": disablePublishing,
  "POST /conexoes/zernio/desconectar": disconnect,
  "POST /conexoes/programas/remover": removeProgram,
};

function handleWebError(error: unknown, env: Env, pathname: string): Response {
  if (error instanceof AuthorizationError && error.redirectTo) return redirect(error.redirectTo);
  if (error instanceof AuthorizationError && error.description.includes("not started in this browser"))
    return page("Não deu certo", lostCookie(env), new Headers(), 400);
  if (error instanceof CimdFetchError) return page("Não deu certo", unverifiedApp(error), new Headers(), 400);
  if (error instanceof AuthorizationError) {
    return page("Não deu certo", `<p>${escapeHtml(error.description)}</p><p>Comece de novo.</p>`, new Headers(), 400);
  }
  console.error("erro na rota", pathname, (error as Error).message);
  return page("Erro", "<p>Algo falhou. Tente de novo.</p>", new Headers(), 500);
}

export async function handleWeb(request: Request, env: WebEnv): Promise<Response> {
  const { pathname } = new URL(request.url);
  try {
    if (pathname === "/callback") return await zernioCallback(request, env);
    const handler = routes[`${request.method} ${pathname}`];
    return handler ? await handler(request, env) : new Response("Não encontrado", { status: 404 });
  } catch (error) {
    return handleWebError(error, env, pathname);
  }
}

const consentText = (publishes: boolean, comments: boolean) =>
  publishes
    ? `<p>O app poderá ler métricas e publicar, agendar, editar e apagar posts, com texto e arquivos.
Cada ação pede a sua aprovação num formulário ou, se o servidor permitir, pelo chat quando o programa não
mostra o formulário. Nos dois casos o servidor depende de o programa mostrar a prévia de verdade:
autorize só programas em que você confia.
Permissões no Zernio: <code>${comments ? ZERNIO_COMMENT_SCOPES : ZERNIO_WRITE_SCOPES}</code>.
${comments ? "Também poderá ler e responder comentários, com a sua aprovação." : ""}</p>`
    : `<p>O app consulta o Zernio com as permissões <code>${ZERNIO_SCOPES}</code> (ver contas conectadas e
métricas), sem publicar nada. Se você ativar a publicação depois, este app também poderá pedir para publicar,
sempre com a sua aprovação.</p>`;

/** Tela de consentimento nossa, por aplicativo: a protecao contra confused deputy. */
async function showConsent(request: Request, env: WebEnv): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const authRequest = await oauth.parseAuthRequest(request);
  const details = await oauth.describeConsent(authRequest);
  const consent = await oauth.beginConsent(authRequest);
  const publishes = await wantsPublishing(env);
  const comments = await connectionsOf(env, allowedUserId(env)).wantsComments();
  return page(
    "Autorizar aplicativo",
    `<p>Permitir que <strong>${escapeHtml(details.clientName)}</strong> ${publishes ? "leia as suas métricas e publique" : "leia as suas métricas"}?</p>
${consentText(publishes, comments)}
<p>${details.clientDomain ? `Publicado por <strong>${escapeHtml(details.clientDomain)}</strong>.` : "O app se registrou sozinho; o nome não é verificado."}
O acesso será enviado para <strong>${escapeHtml(details.redirectHost)}</strong>.</p>
${details.redirectIsLoopback ? "<p>É um app no seu computador. Continue só se foi você que acabou de iniciar o login.</p>" : ""}
<form method="post"><input type="hidden" name="handle" value="${escapeHtml(consent.handle)}">
<div class="actions"><button name="decision" value="approve">Permitir e entrar com Zernio</button>
<button class="secondary" name="decision" value="deny">Recusar</button></div></form>`,
    consent.headers,
  );
}

async function answerConsent(request: Request, env: WebEnv): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const form = await request.formData();
  const handle = String(form.get("handle"));
  if (form.get("decision") !== "approve") {
    const denied = await oauth.denyConsent(request, handle);
    return new Response(null, { status: 302, headers: denied.headers });
  }
  const approved = await oauth.approveConsent(request, handle);
  const verifier = randomToken() + randomToken();
  const scope = await loginScope(env);
  const { state, headers } = await oauth.beginUpstream(approved.request, {
    data: { verifier, scope, startedAt: Date.now() },
    headers: approved.headers,
  });
  return redirect(await zernioAuthorizeUrl(env, state, await sha256(verifier), scope), headers);
}

/** Entra com o Zernio e, no mesmo passo, guarda o token que lê as métricas. */
async function signIn(env: Env, params: URLSearchParams, login: Omit<Login, "state">) {
  const { user, tokens } = await zernioLogin(env, params, login.verifier, login.scope ?? ZERNIO_SCOPES);
  const userId = `zernio-${user.id}`;
  if (userId !== allowedUserId(env)) {
    await revokeZernio(env, tokens);
    return { user, userId: null };
  }
  await connectionsOf(env, userId).save({ ...tokens, startedAt: login.startedAt });
  return { user, userId };
}

const forbidden = (user: Identity) =>
  page(
    "Acesso negado",
    `<p>A conta <strong>${escapeHtml(user.name)}</strong> não pode usar este servidor.</p>
<p>Se o servidor é seu, coloque este id em <code>ALLOWED_ZERNIO_USER_ID</code> e entre de novo:
<code>${escapeHtml(user.id)}</code></p>`,
    new Headers(),
    403,
  );

const cancelled = (headers = new Headers()) => page("Login cancelado", "<p>Nada foi autorizado.</p>", headers, 400);

/** O Zernio volta aqui tanto no login do Claude quanto no login da página de conexões. */
async function zernioCallback(request: Request, env: WebEnv): Promise<Response> {
  const params = new URL(request.url).searchParams;

  const name = loginCookie(params.get("state") ?? "");
  const web = await verify<Login>(env.SESSION_SECRET, "login", readCookie(request, name));
  if (web && web.state === params.get("state")) {
    if (params.get("error")) return cancelled();
    const { user, userId } = await signIn(env, params, web);
    if (!userId) return forbidden(user);
    const value = await sign(env.SESSION_SECRET, "session", { userId, login: user.name }, 3600);
    const headers = new Headers();
    headers.append("Set-Cookie", cookie(SESSION, value, 3600));
    headers.append("Set-Cookie", cookie(name, "", 0));
    return redirect(`${env.PUBLIC_URL}/conexoes`, headers);
  }

  const { request: original, data, headers } = await env.OAUTH_PROVIDER.finishUpstream<Omit<Login, "state">>(request);
  if (params.get("error")) return cancelled(headers);
  const { user, userId } = await signIn(env, params, data);
  if (!userId) return forbidden(user);
  const props: Props = { userId, login: user.name };
  const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
    request: original,
    userId,
    metadata: {},
    scope: original.scope,
    props,
  });
  return redirect(redirectTo, headers);
}

async function startWebLogin(env: Env, requested?: string): Promise<Response> {
  const scope = requested ?? (await loginScope(env));
  const login: Login = {
    state: randomToken(),
    verifier: randomToken() + randomToken(),
    scope,
    startedAt: Date.now(),
  };
  const headers = new Headers();
  headers.append(
    "Set-Cookie",
    cookie(loginCookie(login.state), await sign(env.SESSION_SECRET, "login", login, 600), 600),
  );
  return redirect(await zernioAuthorizeUrl(env, login.state, await sha256(login.verifier), scope), headers);
}

/** Formulário de um botão só, sempre com o código contra CSRF. */
const actionForm = (action: string, csrf: string, label: string, style: "" | "secondary" | "danger" = "") =>
  `<form method="post" action="${action}">
<input type="hidden" name="csrf" value="${csrf}">
<div class="actions"><button${style && ` class="${style}"`}>${label}</button></div></form>`;

const card = (title: string, badge: string, on: boolean, body: string) =>
  `<section class="card"><div class="head"><h2>${title}</h2><span class="badge${on ? " on" : ""}">${badge}</span></div>
${body}</section>`;

const field = (label: string, hint: string, name: string, value: string, max: number) =>
  `<label>${label}<small>${hint}</small><input name="${name}" value="${escapeHtml(value)}" maxlength="${max}"></label>`;

function preferencesForm(prefs: Preferences, csrf: string, saved: boolean): string {
  const tone = prefs.tomDeEscrita ?? "";
  return `<section class="card"><h2>Preferências</h2>
${saved ? '<p class="notice" role="status">Preferências salvas.</p>' : ""}
<form method="post" action="/conexoes/preferencias">
<input type="hidden" name="csrf" value="${csrf}">
${field("Fuso horário", "Guardado, mas ainda sem efeito: métricas em UTC, agendamento em Brasília", "fuso", prefs.fuso, MAX_TIMEZONE_LENGTH)}
${field("Idioma", "Como pt-BR ou en-US", "idioma", prefs.idioma, MAX_LANGUAGE_LENGTH)}
${field("Tom de escrita", "Opcional", "tom_de_escrita", tone, MAX_TONE_LENGTH)}
<div class="actions"><button>Salvar preferências</button></div></form></section>`;
}

function publishingSection(enabled: boolean, csrf: string): string {
  if (enabled) {
    const body = `<p class="muted">O servidor pode publicar (<code>posts:read posts:write</code>).</p>
${actionForm("/conexoes/publicacao/desativar", csrf, "Desativar publicação", "danger")}`;
    return card("Publicação", "Ativa", true, body);
  }
  const body = `<p class="muted">Somente leitura.</p>
${actionForm("/conexoes/publicacao/ativar", csrf, "Ativar publicação")}`;
  return card("Publicação", "Desativada", false, body);
}

function commentsSection(enabled: boolean, csrf: string): string {
  const body = enabled
    ? `<p class="muted">O servidor lê e responde comentários (<code>messaging:read messaging:write</code>).
Para revogar, use "Desativar publicação".</p>`
    : `<p class="muted">Opcional. Ativar também liga a publicação.</p>
${actionForm("/conexoes/comentarios/ativar", csrf, "Ativar comentários", "secondary")}`;
  return card("Comentários", enabled ? "Ativos" : "Desativados", enabled, body);
}

type View = {
  login: string;
  csrf: string;
  canPublish: boolean;
  canComment: boolean;
  prefs: Preferences;
  saved: boolean;
  programs: Program[];
};

function connectionsPage({ login, csrf, canPublish, canComment, prefs, saved, programs }: View) {
  const account = `<p class="muted">Você entrou como <strong>${escapeHtml(login)}</strong>.</p>
${actionForm("/conexoes/zernio/desconectar", csrf, "Desconectar", "secondary")}`;
  return (
    card("Zernio", "Conectado", true, account) +
    publishingSection(canPublish, csrf) +
    commentsSection(canComment, csrf) +
    programsSection(programs, csrf) +
    preferencesForm(prefs, csrf, saved)
  );
}

async function showConnections(request: Request, env: WebEnv): Promise<Response> {
  // o cookie vale para um endereço só: quem abre por 127.0.0.1 voltaria em localhost sem ele
  if (new URL(request.url).origin !== new URL(env.PUBLIC_URL).origin) return redirect(`${env.PUBLIC_URL}/conexoes`);
  const user = await session(request, env);
  const connections = user ? connectionsOf(env, user.userId) : null;
  if (!user || !connections || !(await connections.connected())) return startWebLogin(env);
  const csrf = await csrfFor(env, user);
  const prefs = await connections.getPreferences();
  const canPublish = await connections.publishingEnabled();
  const saved = new URL(request.url).searchParams.get("salvo") === "1";
  const canComment = await connections.commentsEnabled();
  const programs = await listPrograms(env.OAUTH_PROVIDER, user.userId);
  const view = { login: user.login, csrf, canPublish, canComment, prefs, saved, programs };
  return page("Conexões", connectionsPage(view));
}

async function verifiedPostUser(request: Request, env: WebEnv): Promise<{ user: Session; form: FormData } | null> {
  const user = await session(request, env);
  const form = await request.formData();
  if (!user || form.get("csrf") !== (await csrfFor(env, user))) return null;
  return { user, form };
}

async function savePreferences(request: Request, env: WebEnv): Promise<Response> {
  const verified = await verifiedPostUser(request, env);
  if (!verified) return new Response("Recusado", { status: 403 });
  const patch: Partial<Preferences> = {
    fuso: String(verified.form.get("fuso") ?? ""),
    idioma: String(verified.form.get("idioma") ?? ""),
    tomDeEscrita: String(verified.form.get("tom_de_escrita") ?? ""),
  };
  try {
    mergePreferences(undefined, patch);
    await connectionsOf(env, verified.user.userId).updatePreferences(patch);
  } catch (error) {
    if (error instanceof RangeError)
      return page(
        "Preferências inválidas",
        `<p>${escapeHtml(error.message)}</p><p><a href="/conexoes">Voltar</a></p>`,
        new Headers(),
        400,
      );
    throw error;
  }
  return redirect(`${env.PUBLIC_URL}/conexoes?salvo=1`);
}

async function removeProgram(request: Request, env: WebEnv): Promise<Response> {
  const verified = await verifiedPostUser(request, env);
  if (!verified) return new Response("Recusado", { status: 403 });
  // o id só vale dentro das autorizações da própria pessoa
  await env.OAUTH_PROVIDER.revokeGrant(String(verified.form.get("grant")), verified.user.userId);
  return redirect(`${env.PUBLIC_URL}/conexoes`);
}

async function enablePublishing(request: Request, env: WebEnv): Promise<Response> {
  if (!(await verifiedPostUser(request, env))) return new Response("Recusado", { status: 403 });
  return startWebLogin(env, ZERNIO_WRITE_SCOPES);
}

async function enableComments(request: Request, env: WebEnv): Promise<Response> {
  if (!(await verifiedPostUser(request, env))) return new Response("Recusado", { status: 403 });
  return startWebLogin(env, ZERNIO_COMMENT_SCOPES);
}

/** Revogar a permissão não tira nada da fila do Zernio: quem tem agendamento precisa saber. */
async function scheduledWarning(connections: DurableObjectStub<Connections>): Promise<string> {
  const count = (await connections.listDrafts()).filter(
    (draft) => draft.status === "agendado" && (draft.scheduledFor ?? 0) > Date.now(),
  ).length;
  if (!count) return "";
  return `<p><strong>Atenção:</strong> ${count} post(s) agendado(s) continuam na fila do Zernio e vão sair.
Para cancelar, apague no painel do Zernio ou reative a publicação e peça o cancelamento.</p>`;
}

async function disablePublishing(request: Request, env: WebEnv): Promise<Response> {
  const verified = await verifiedPostUser(request, env);
  if (!verified) return new Response("Recusado", { status: 403 });
  const connections = connectionsOf(env, verified.user.userId);
  const scheduled = await scheduledWarning(connections);
  await connections.disconnect();
  const headers = new Headers({ "Set-Cookie": cookie(SESSION, "", 0) });
  return page(
    "Publicação desativada",
    `<p>Permissão de escrita revogada. <a href="/conexoes">Entrar de novo só com leitura</a>.</p>
<p>Para conferir, veja os apps conectados nas configurações do Zernio.</p>${scheduled}`,
    headers,
  );
}

async function disconnect(request: Request, env: WebEnv): Promise<Response> {
  const user = await session(request, env);
  const form = await request.formData();
  if (!user || form.get("csrf") !== (await csrfFor(env, user))) return new Response("Recusado", { status: 403 });
  const connections = connectionsOf(env, user.userId);
  const scheduled = await scheduledWarning(connections);
  await connections.disconnect();
  // desconectar corta também os programas: entrar de novo não pode devolver o acesso sozinho
  await revokeAllPrograms(env.OAUTH_PROVIDER, user.userId);
  const headers = new Headers({ "Set-Cookie": cookie(SESSION, "", 0) });
  return page("Desconectado", `<p><a href="/conexoes">Entrar de novo</a></p>${scheduled}`, headers);
}
