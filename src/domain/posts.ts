/** Regras sobre posts do LinkedIn. Funções puras, sem rede. */
import type { Traits } from "./traits";

export type SavedPost = {
  urn: string;
  publishedAt?: string;
  nickname?: string;
  text?: string;
  /** De onde veio o cadastro. `zernio` fica para quando a publicação existir. */
  origin?: "link" | "zernio";
  /** Instante em que saiu, só dos publicados por aqui (o agendado usa a hora marcada). */
  publishedTime?: number;
  traits?: Traits;
};

export const HOW_TO_GET_URN =
  'Cole o link curto (lnkd.in) do botão de copiar link do post ou, no menu "…", "Incorporar publicação" e o código. ' +
  "Links de activity não servem, porque o Zernio só aceita share ou ugcPost.";

/** Aceita URN, código de incorporação ou link que já traga share/ugcPost. */
export function parsePostUrn(input: string): string | null {
  const text = input.replace(/%3A/gi, ":");
  const direct = /urn:li:(share|ugcPost):(\d{10,25})/.exec(text);
  if (direct) return `urn:li:${direct[1]}:${direct[2]}`;
  const slug = /linkedin\.com\/posts\/\S*?-(share|ugcPost)-(\d{10,25})/.exec(text);
  return slug ? `urn:li:${slug[1]}:${slug[2]}` : null;
}

/**
 * Data de criação tirada do número do URN (os bits altos são o horário).
 * Num post agendado é o dia em que foi criado, não o da publicação: por isso é só uma estimativa.
 */
export function estimatedDate(urn: string): string {
  const id = BigInt(urn.slice(urn.lastIndexOf(":") + 1));
  return new Date(Number(id >> 22n)).toISOString().slice(0, 10);
}

export const dateOf = (post: SavedPost) => post.publishedAt ?? estimatedDate(post.urn);

/** O instante em que saiu; sem a hora, o começo do dia (UTC). */
export const timeOf = (post: SavedPost) => post.publishedTime ?? Date.parse(dateOf(post));

/**
 * O Zernio só mede cliques em páginas de empresa; em perfil pessoal devolve 0.
 * Como número ausente deve ser `null` (nunca zero), convertemos 0 em `null`
 * preservando valores positivos caso a API passe a devolver cliques reais.
 */
export function normalizePostMetrics(metrics: Record<string, number | null>): Record<string, number | null> {
  if (metrics.clicks !== 0) return metrics;
  return { ...metrics, clicks: null };
}
