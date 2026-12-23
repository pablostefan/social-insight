import {
  discoverAuthorizationServerMetadata,
  exchangeAuthorization,
  refreshAuthorization,
  registerClient,
} from "@modelcontextprotocol/client";

/** O nosso servidor no papel de cliente OAuth do Zernio: o mesmo token identifica a pessoa e lê as métricas. */
export const ZERNIO_ISSUER = "https://zernio.com";
/** Claims OpenID Connect; `sub` é o id estável da pessoa no Zernio. */
export const ZERNIO_USERINFO_URL = `${ZERNIO_ISSUER}/api/oauth/userinfo`;

// leitura padrão: sem posts:write nem qualquer outra permissão de escrita
export const ZERNIO_SCOPES = "accounts:read analytics:read";
// ativado só quando a pessoa clica em "Ativar publicação" em /conexoes
export const ZERNIO_WRITE_SCOPES = "accounts:read analytics:read posts:read posts:write";

// ativado só quando a pessoa clica em "Ativar comentários": quem não usa não dá essa permissão
export const ZERNIO_COMMENT_SCOPES = `${ZERNIO_WRITE_SCOPES} messaging:read messaging:write`;

/** Login que pede escrita (publicação, com ou sem comentários). */
export const asksToWrite = (scope?: string) => scope === ZERNIO_WRITE_SCOPES || scope === ZERNIO_COMMENT_SCOPES;

export const hasCommentScopes = (scope?: string) => {
  const parts = new Set(scope?.split(/\s+/));
  return parts.has("messaging:read") && parts.has("messaging:write");
};

export const hasWriteScopes = (scope?: string): boolean => {
  if (!scope) return false;
  const parts = new Set(scope.split(/\s+/));
  return parts.has("posts:read") && parts.has("posts:write");
};

export const zernioRedirectUri = (publicUrl: string) => `${publicUrl}/callback`;

export async function zernioMetadata() {
  const metadata = await discoverAuthorizationServerMetadata(ZERNIO_ISSUER);
  if (!metadata) throw new Error("Não foi possível ler a configuração de login do Zernio");
  return metadata;
}

export { exchangeAuthorization, refreshAuthorization, registerClient };
