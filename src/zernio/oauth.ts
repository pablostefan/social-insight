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

// leitura padrão: sem posts nem mensagens
export const ZERNIO_SCOPES = "accounts:read analytics:read";

export type Level = "off" | "ler" | "escrever";
export type Access = { publicacao: Level; comentarios: Level };
export const NO_ACCESS: Access = { publicacao: "off", comentarios: "off" };

/** O Zernio separa ler e escrever por recurso; escrever pede os dois. Comentários não dependem de posts. */
const scopesOf = (resource: string, level: Level) =>
  level === "off" ? [] : level === "ler" ? [`${resource}:read`] : [`${resource}:read`, `${resource}:write`];

export const scopeFor = ({ publicacao, comentarios }: Access) =>
  [ZERNIO_SCOPES, ...scopesOf("posts", publicacao), ...scopesOf("messaging", comentarios)].join(" ");

export const accessOf = (scope?: string): Access => {
  const parts = new Set(scope?.split(/\s+/));
  const level = (resource: string): Level =>
    parts.has(`${resource}:write`) ? "escrever" : parts.has(`${resource}:read`) ? "ler" : "off";
  return { publicacao: level("posts"), comentarios: level("messaging") };
};

const RANK: Record<Level, number> = { off: 0, ler: 1, escrever: 2 };
const higher = (a: Level, b: Level) => (RANK[a] >= RANK[b] ? a : b);

export const union = (a: Access, b: Access): Access => ({
  publicacao: higher(a.publicacao, b.publicacao),
  comentarios: higher(a.comentarios, b.comentarios),
});

/** Alguma área de `wanted` fica abaixo de `current`. */
export const reduces = (wanted: Access, current: Access) =>
  RANK[wanted.publicacao] < RANK[current.publicacao] || RANK[wanted.comentarios] < RANK[current.comentarios];

export const zernioRedirectUri = (publicUrl: string) => `${publicUrl}/callback`;

export async function zernioMetadata() {
  const metadata = await discoverAuthorizationServerMetadata(ZERNIO_ISSUER);
  if (!metadata) throw new Error("Não foi possível ler a configuração de login do Zernio");
  return metadata;
}

export { exchangeAuthorization, refreshAuthorization, registerClient };
