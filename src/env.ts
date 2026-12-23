import type { Connections } from "./connections";

export interface Env {
  PUBLIC_URL: string;
  /** Id da única pessoa do Zernio que pode entrar. Vazio: ninguém entra, e a tela mostra o id. */
  ALLOWED_ZERNIO_USER_ID: string;
  TOKEN_KEY: string;
  /** Só durante uma troca de chave: a chave antiga, para abrir o que ainda não foi recifrado. */
  TOKEN_KEY_PREVIOUS?: string;
  SESSION_SECRET: string;
  /** "sim" liga a aprovação escrita no chat (src/tools/chat-approval.ts). */
  APROVACAO_NO_CHAT?: string;
  /** Ajusta `AUTO_CANCEL_MS` (src/tools/chat-approval.ts). */
  APROVACAO_AUTO_CANCELA_MS?: string;
  OAUTH_KV: KVNamespace;
  /** Limite por IP nas rotas de login. */
  LOGIN_LIMIT: RateLimit;
  CONNECTIONS: DurableObjectNamespace<Connections>;
}

/** Quem esta usando. Fica cifrado dentro do grant do nosso servidor OAuth. */
export type Props = { userId: string; login: string };

export const allowedUserId = (env: Env) => `zernio-${env.ALLOWED_ZERNIO_USER_ID}`;
