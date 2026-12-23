import type { Env } from "../env";
import { TIMEOUT_MS } from "../zernio/api";
import {
  exchangeAuthorization,
  ZERNIO_ISSUER,
  ZERNIO_SCOPES,
  ZERNIO_USERINFO_URL,
  zernioMetadata,
  zernioRedirectUri,
} from "../zernio/oauth";

export type ZernioTokens = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  /** Escopo efetivamente concedido pelo Zernio (pode vir em outra ordem ou reduzido). */
  scope?: string;
  /** Escopo exato usado ao registrar o cliente DCR que emitiu este token. */
  clientScope?: string;
  /** Quando o login começou, para descartar um que ficou velho no meio do caminho. */
  startedAt?: number;
};
export type Identity = { id: string; name: string };

/** O registro do nosso servidor no Zernio é um só para todos (por conjunto de escopos). */
export const zernioClient = (env: Env, scope = ZERNIO_SCOPES) =>
  env.CONNECTIONS.get(env.CONNECTIONS.idFromName("zernio-client")).client(scope);

export async function zernioAuthorizeUrl(
  env: Env,
  state: string,
  codeChallenge: string,
  scope = ZERNIO_SCOPES,
): Promise<string> {
  const metadata = await zernioMetadata();
  const url = new URL(metadata.authorization_endpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", (await zernioClient(env, scope)).client_id);
  url.searchParams.set("redirect_uri", zernioRedirectUri(env.PUBLIC_URL));
  url.searchParams.set("scope", scope);
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

/**
 * Troca o código e pergunta ao Zernio de quem é o token que o próprio servidor acabou de receber.
 * Nada vindo do navegador diz quem a pessoa é.
 */
export async function zernioLogin(
  env: Env,
  params: URLSearchParams,
  codeVerifier: string,
  scope = ZERNIO_SCOPES,
): Promise<{ user: Identity; tokens: ZernioTokens }> {
  const tokens = await exchangeAuthorization(ZERNIO_ISSUER, {
    metadata: await zernioMetadata(),
    clientInformation: await zernioClient(env, scope),
    authorizationCode: params.get("code") ?? "",
    iss: params.get("iss") ?? undefined,
    codeVerifier,
    redirectUri: zernioRedirectUri(env.PUBLIC_URL),
  });
  const response = await fetch(ZERNIO_USERINFO_URL, {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error("Não foi possível ler o perfil no Zernio");
  const info = (await response.json()) as { sub?: string; name?: string };
  if (!info.sub) throw new Error("O Zernio não disse quem é a pessoa");
  return {
    user: { id: info.sub, name: info.name ?? "conta Zernio" },
    tokens: { ...tokens, scope: tokens.scope ?? scope, clientScope: scope },
  };
}

export async function revokeZernio(env: Env, tokens: ZernioTokens): Promise<void> {
  const metadata = (await zernioMetadata()) as { revocation_endpoint?: string };
  if (!metadata.revocation_endpoint) return;
  await fetch(metadata.revocation_endpoint, {
    method: "POST",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      token: tokens.refresh_token ?? tokens.access_token,
      client_id: (await zernioClient(env, tokens.clientScope ?? ZERNIO_SCOPES)).client_id,
    }),
  });
}
