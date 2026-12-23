/** Leituras da API REST v2 do Zernio. Nenhuma função aqui escreve nada; a publicação fica em `publishing.ts`. */

export const BASE = "https://api.zernio.com/v2";
export const TIMEOUT_MS = 15_000;
/** Teto de páginas por leitura: 366 dias cabem em 4 páginas de 100. */
const MAX_PAGES = 5;

/** O que fazer em cada recusa conhecida. */
const NEXT_STEP: Record<string, string> = {
  linkedin_reconnect_required: "Reconecte a conta do LinkedIn no Zernio para dar essa permissão.",
  duplicate_content: "Mude o texto: o mesmo conteúdo já foi enviado nas últimas 24 h.",
  linkedin_mentions_invalid: "Confira os links das marcações ou tire o @[...].",
  linkedin_mentions_limit_exceeded: "Use no máximo 10 marcações.",
  reconnect_required: "Reconecte a conta do LinkedIn no Zernio.",
  insufficient_permissions: "Ative a publicação de novo na página de conexões.",
  media_empty_or_corrupt: "Gere o arquivo de novo e envie outra vez.",
  invalid_resource_state: "O post mudou de estado: consulte estado_da_publicacao.",
  platform_api_error: "O LinkedIn recusou. Confira o conteúdo e tente mais tarde.",
};

/** Mensagem que pode ir direto para o modelo: não leva token nem corpo de resposta. */
export class ZernioError extends Error {}

export type Destination = { id: string; name: string; urn?: string; isDefault?: boolean };
export type LinkedInAccount = { id: string; name: string; profileId?: string };

export type MetricRow = { date: string | null; metrics: Record<string, number | null> };
type Page<T> = {
  data: T[];
  pagination?: { nextCursor?: string | null; hasMore?: boolean };
  meta?: { unavailableMetrics?: { metric: string }[] };
};
type ErrorBody = { error?: { code?: string; param?: string } };
type Account = {
  id: string;
  profileId?: string;
  displayName?: string;
  username?: string;
  isActive?: boolean;
  isEnabled?: boolean;
};
export type Metrics = { rows: MetricRow[]; unavailable: string[] };
export const ACCOUNT_METRICS = "impressions,reach,reactions,comments,shares,saves,sends";

export class ZernioApi {
  constructor(
    protected readonly token: string,
    /** Reserva uma leitura no limite por hora; `false` quando acabou. */
    private readonly reserve: () => Promise<boolean>,
  ) {}

  protected async get<T>(path: string, params: Record<string, string>): Promise<T> {
    if (!(await this.reserve()))
      throw new ZernioError("Limite de leituras por hora atingido. Tente de novo mais tarde ou peça um período menor.");
    let response: Response;
    try {
      response = await fetch(`${BASE}${path}?${new URLSearchParams(params)}`, {
        headers: { Authorization: `Bearer ${this.token}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new ZernioError("O Zernio não respondeu. Tente de novo.");
    }
    if (response.ok) return (await response.json()) as T;
    throw new ZernioError(await this.failure(response, path));
  }

  /** Mensagem segura: só o código e o parâmetro do erro, que ajudam a corrigir e não carregam dados. */
  protected async failure(response: Response, path: string): Promise<string> {
    if (response.status === 412) return "Falta permissão do LinkedIn no Zernio. Reconecte a conta lá.";
    if (response.status === 401) return "O Zernio recusou o acesso. Reconecte na página de conexões.";
    if (response.status === 429) return "O Zernio pediu para esperar (muitas consultas).";
    const { error } = ((await response.json().catch(() => ({}))) as ErrorBody) ?? {};
    const detail = [error?.code, error?.param].filter(Boolean).join(": ");
    console.error("Zernio", response.status, path, detail);
    const next = NEXT_STEP[error?.code ?? ""];
    const base = `O Zernio respondeu com erro ${response.status}${detail ? ` (${detail})` : ""}.`;
    return next ? `${base} ${next}` : base;
  }

  async linkedInAccounts(): Promise<LinkedInAccount[]> {
    const body = await this.get<Page<Account>>("/accounts", { platform: "linkedin" });
    return body.data
      .filter((a) => a.isActive !== false && a.isEnabled !== false)
      .map((a) => ({ id: a.id, name: a.displayName || a.username || a.id, profileId: a.profileId }));
  }

  /** A conta do perfil: a primeira ativa que não seja uma Page. `others` diz quantas ficaram de fora. */
  async linkedInAccount(): Promise<LinkedInAccount & { others: number }> {
    const active = await this.linkedInAccounts();
    let [account] = active;
    if (active.length > 1) account = (await this.firstMember(active)) ?? account;
    if (!account) throw new ZernioError("Nenhuma conta do LinkedIn ativa no Zernio.");
    return { ...account, others: active.length - 1 };
  }

  private async firstMember(accounts: LinkedInAccount[]) {
    for (const account of accounts) if (!(await this.defaultPage(account.id))) return account;
  }

  /** A Page em que a conta publica por padrão; `undefined` numa conta de perfil. */
  async defaultPage(accountId: string): Promise<Destination | undefined> {
    const fallback = (await this.linkedInDestinations(accountId)).find((d) => d.isDefault);
    return fallback?.urn?.startsWith("urn:li:organization:") ? fallback : undefined;
  }

  /** Métricas, público e reações de Page só existem numa conta do Zernio conectada como a Page. */
  async pageAccount(page: string): Promise<LinkedInAccount> {
    for (const account of await this.linkedInAccounts())
      if ((await this.defaultPage(account.id))?.urn === `urn:li:organization:${page}`) return account;
    throw new ZernioError(
      `Nenhuma conta do Zernio está conectada como a Page ${page}. No Zernio, crie outro perfil e conecte ` +
        "o LinkedIn nele escolhendo a Page (a conta do perfil pessoal continua como está).",
    );
  }

  /** Onde a conta pode publicar: o perfil e as Pages, com o destino padrão marcado. */
  async linkedInDestinations(accountId: string): Promise<Destination[]> {
    const path = `/accounts/${encodeURIComponent(accountId)}/destinations`;
    const all: Destination[] = [];
    let cursor: string | undefined;
    // a lista é paginada; poucas voltas bastam para as Pages de uma pessoa
    for (let turn = 0; turn < 10; turn++) {
      const body = await this.get<{ data: Destination[]; pagination?: { hasMore?: boolean; nextCursor?: string } }>(
        path,
        cursor ? { cursor } : {},
      );
      all.push(...body.data);
      cursor = body.pagination?.hasMore ? body.pagination.nextCursor : undefined;
      if (!cursor) break;
    }
    return all;
  }

  async linkedInAccountId(): Promise<string> {
    return (await this.linkedInAccount()).id;
  }

  /** Segue o cursor até o fim; cada página conta no limite de leituras. */
  private async metrics(path: string, params: Record<string, string>): Promise<Metrics> {
    const rows: MetricRow[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const query: Record<string, string> = cursor ? { ...params, cursor } : params;
      const body: Page<MetricRow> = await this.get(path, query);
      rows.push(...body.data);
      cursor = body.pagination?.hasMore ? (body.pagination.nextCursor ?? undefined) : undefined;
      if (!cursor) return { rows, unavailable: body.meta?.unavailableMetrics?.map((u) => u.metric) ?? [] };
    }
    throw new ZernioError("O Zernio devolveu páginas demais. Peça um período menor.");
  }

  accountTotals(accountId: string, fromDate: string, toDate: string) {
    return this.metrics("/metrics/insights", { accountId, fromDate, toDate, metrics: ACCOUNT_METRICS });
  }

  dailyImpressions(accountId: string, fromDate: string, toDate: string) {
    const params = { accountId, fromDate, toDate, metrics: "impressions", granularity: "day" };
    return this.metrics("/metrics/insights", params);
  }

  /** O LinkedIn não dá alcance por dia; pedir um dia só devolve o daquele dia. */
  reachOn(accountId: string, day: string) {
    return this.metrics("/metrics/insights", { accountId, fromDate: day, toDate: day, metrics: "reach" });
  }

  dailyFollowers(accountId: string, fromDate: string, toDate: string) {
    const params = { accountId, fromDate, toDate, metrics: "followers", granularity: "day" };
    return this.metrics("/metrics/accounts", params);
  }

  /** O saldo (`followersGrowth`) o Zernio só dá no total do período. */
  followerTotals(accountId: string, fromDate: string, toDate: string) {
    const params = { accountId, fromDate, toDate, metrics: "followers,followersGrowth", granularity: "total" };
    return this.metrics("/metrics/accounts", params);
  }

  /** Posts do período agrupados (horário de publicação ou idade). */
  async grouped<Row>(groupBy: string, range: { accountId: string; fromDate: string; toDate: string }) {
    return (await this.get<{ data: Row[] }>("/metrics/posts", { ...range, groupBy })).data;
  }

  /** Sempre o acumulado desde a publicação: o Zernio recusa datas para um post. */
  postTotals(accountId: string, urn: string) {
    return this.metrics("/metrics/insights", { accountId, platformPostId: urn });
  }
}
