import { AuthorizationError, CimdFetchError, type OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import type { Connections } from "../connections";
import { mergePreferences, type Preferences } from "../domain/preferences";
import { allowedUserId, type Env, type Props } from "../env";
import { type Access, reduces, scopeFor, ZERNIO_SCOPES } from "../zernio/oauth";
import { pauseAutoReplies } from "./auto-replies";
import { connectionsPage } from "./connections-page";
import { randomToken, sha256, sign, verify } from "./crypto";
import { cookie, escapeHtml, page, readCookie, redirect } from "./http";
import { chosenAccess, consentText } from "./permissions";
import { downloadData, eraseData } from "./personal-data";
import { listPrograms, revokeAllPrograms } from "./programs";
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

const wantedAccess = (env: Env) => connectionsOf(env, allowedUserId(env)).wantedAccess();

/** Quem ativou a publicação ou os comentários continua com eles ao entrar de novo, por qualquer caminho. */
const loginScope = async (env: Env) => scopeFor(await wantedAccess(env));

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
  "POST /conexoes/permissoes": savePermissions,
  "POST /conexoes/zernio/desconectar": disconnect,
  "POST /conexoes/programas/remover": removeProgram,
  "POST /conexoes/dados/baixar": download,
  "POST /conexoes/dados/apagar": erase,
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

/** Tela de consentimento nossa, por aplicativo: a protecao contra confused deputy. */
async function showConsent(request: Request, env: WebEnv): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const authRequest = await oauth.parseAuthRequest(request);
  const details = await oauth.describeConsent(authRequest);
  const consent = await oauth.beginConsent(authRequest);
  const access = await wantedAccess(env);
  const publishes = access.publicacao === "escrever";
  return page(
    "Autorizar aplicativo",
    `<p>Permitir que <strong>${escapeHtml(details.clientName)}</strong> ${publishes ? "leia as suas métricas e publique" : "leia as suas métricas"}?</p>
${consentText(access)}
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

async function startWebLogin(env: Env, requested?: string, startedAt = Date.now()): Promise<Response> {
  const scope = requested ?? (await loginScope(env));
  const login: Login = {
    state: randomToken(),
    verifier: randomToken() + randomToken(),
    scope,
    startedAt,
  };
  const headers = new Headers();
  headers.append(
    "Set-Cookie",
    cookie(loginCookie(login.state), await sign(env.SESSION_SECRET, "login", login, 600), 600),
  );
  return redirect(await zernioAuthorizeUrl(env, login.state, await sha256(login.verifier), scope), headers);
}

async function showConnections(request: Request, env: WebEnv): Promise<Response> {
  // o cookie vale para um endereço só: quem abre por 127.0.0.1 voltaria em localhost sem ele
  if (new URL(request.url).origin !== new URL(env.PUBLIC_URL).origin) return redirect(`${env.PUBLIC_URL}/conexoes`);
  const user = await session(request, env);
  const connections = user ? connectionsOf(env, user.userId) : null;
  if (!user || !connections || !(await connections.connected())) return startWebLogin(env);
  const csrf = await csrfFor(env, user);
  const prefs = await connections.getPreferences();
  const access = await connections.access();
  const saved = new URL(request.url).searchParams.get("salvo") === "1";
  const programs = await listPrograms(env.OAUTH_PROVIDER, user.userId);
  return connectionsPage({ login: user.login, csrf, access, prefs, saved, programs });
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

async function download(request: Request, env: WebEnv): Promise<Response> {
  const verified = await verifiedPostUser(request, env);
  if (!verified) return new Response("Recusado", { status: 403 });
  return downloadData(connectionsOf(env, verified.user.userId));
}

async function erase(request: Request, env: WebEnv): Promise<Response> {
  const verified = await verifiedPostUser(request, env);
  if (!verified) return new Response("Recusado", { status: 403 });
  const connections = connectionsOf(env, verified.user.userId);
  // sem o rascunho, este servidor não consegue mais cancelar o agendado
  const warning = await scheduledWarning(connections, "Para cancelar, apague no painel do Zernio.");
  return eraseData(connections, verified.form.get("confirmo") === "sim", warning);
}

async function removeProgram(request: Request, env: WebEnv): Promise<Response> {
  const verified = await verifiedPostUser(request, env);
  if (!verified) return new Response("Recusado", { status: 403 });
  // o id só vale dentro das autorizações da própria pessoa
  await env.OAUTH_PROVIDER.revokeGrant(String(verified.form.get("grant")), verified.user.userId);
  return redirect(`${env.PUBLIC_URL}/conexoes`);
}

/** Uma ida só ao Zernio, com tudo o que foi escolhido. */
async function savePermissions(request: Request, env: WebEnv): Promise<Response> {
  const verified = await verifiedPostUser(request, env);
  if (!verified) return new Response("Recusado", { status: 403 });
  const connections = connectionsOf(env, verified.user.userId);
  const wanted = chosenAccess(verified.form);
  const enabled = await connections.access();
  const intended = await connections.wantedAccess();
  const same = (other: Access) => scopeFor(wanted) === scopeFor(other);
  if (same(enabled) && same(intended)) return redirect(`${env.PUBLIC_URL}/conexoes`);
  if (reduces(wanted, intended)) return reduceAccess(env, connections, wanted);
  return startWebLogin(env, scopeFor(wanted));
}

/** Reduzir revoga o acesso antes (vale mesmo se a pessoa desistir no Zernio) e pede só o que ficou. */
async function reduceAccess(env: WebEnv, connections: DurableObjectStub<Connections>, wanted: Access) {
  const scheduled = wanted.publicacao === "escrever" ? "" : await scheduledWarning(connections);
  const paused = wanted.comentarios === "escrever" ? "" : await pauseAutoReplies(connections);
  await connections.disconnect();
  // um login iniciado no mesmo milissegundo da desconexão seria tratado como anterior a ela
  const login = await startWebLogin(env, scopeFor(wanted), Date.now() + 1);
  const headers = new Headers(login.headers);
  const location = headers.get("Location") ?? "";
  headers.delete("Location");
  return page(
    "Confirme o novo acesso",
    `<p>O acesso anterior foi apagado daqui e pedimos ao Zernio para revogá-lo.
Para conferir, veja os apps conectados nas configurações do Zernio.</p>
<p><a href="${escapeHtml(location)}">Confirmar no Zernio o que ficou</a>.</p>${scheduled}${paused}`,
    headers,
  );
}

/** Revogar a permissão não tira nada da fila do Zernio: quem tem agendamento precisa saber. */
async function scheduledWarning(
  connections: DurableObjectStub<Connections>,
  how = "Para cancelar, apague no painel do Zernio ou reative a publicação e peça o cancelamento.",
): Promise<string> {
  const queued = (await connections.listDrafts()).filter((draft) => (draft.scheduledFor ?? 0) > Date.now());
  const count = queued.filter((draft) => draft.status === "agendado").length;
  // envio sem resposta: o Zernio pode ter recebido
  const unsure = queued.filter((draft) => draft.status === "incerto" || draft.status === "enviando").length;
  if (!count && !unsure) return "";
  const certain = count ? `${count} post(s) agendado(s) continuam na fila do Zernio e vão sair.` : "";
  const maybe = unsure ? `${unsure} agendamento(s) sem resposta podem estar na fila do Zernio e sair.` : "";
  return `<p><strong>Atenção:</strong> ${certain} ${maybe}
${how}</p>`;
}

async function disconnect(request: Request, env: WebEnv): Promise<Response> {
  const user = await session(request, env);
  const form = await request.formData();
  if (!user || form.get("csrf") !== (await csrfFor(env, user))) return new Response("Recusado", { status: 403 });
  const connections = connectionsOf(env, user.userId);
  const scheduled = await scheduledWarning(connections);
  const paused = await pauseAutoReplies(connections);
  await connections.disconnect();
  // desconectar corta também os programas: entrar de novo não pode devolver o acesso sozinho
  await revokeAllPrograms(env.OAUTH_PROVIDER, user.userId);
  const headers = new Headers({ "Set-Cookie": cookie(SESSION, "", 0) });
  return page("Desconectado", `<p><a href="/conexoes">Entrar de novo</a></p>${scheduled}${paused}`, headers);
}
