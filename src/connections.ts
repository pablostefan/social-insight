import { DurableObject } from "cloudflare:workers";
import { decrypt, encrypt } from "./auth/crypto";
import { revokeZernio, type ZernioTokens, zernioClient } from "./auth/zernio";
import {
  canSend,
  DAILY_LIMITS,
  DRAFT_TTL_MS,
  type Draft,
  isDraftExpired,
  type LimitedAction,
  MAX_PUBLISH_PER_DAY,
  RESEND_WINDOW_MS,
} from "./domain/drafts";
import type { Media } from "./domain/media";
import type { SavedPost } from "./domain/posts";
import { mergePreferences, type Preferences } from "./domain/preferences";
import type { Env } from "./env";
import {
  type Access,
  accessOf,
  NO_ACCESS,
  reduces,
  refreshAuthorization,
  registerClient,
  union,
  ZERNIO_ISSUER,
  ZERNIO_SCOPES,
  zernioMetadata,
  zernioRedirectUri,
} from "./zernio/oauth";

export const READS_PER_HOUR = 100;
type StoredPreferences = Partial<Preferences> & { fusoVale?: boolean };
type ChatApproval = { codigo: string; hash: string; expiresAt: number };
const MAX_POSTS = 500;
const APPROVAL_TTL_MS = 10 * 60_000;
/** Uma mudança "em andamento" há mais que isto foi interrompida. */
const STALE_CHANGE_MS = 60_000;

/** Arquivo que o servidor mandou enviar; só estes podem entrar num post. */
export type PendingUpload = Pick<Media, "id" | "url" | "name" | "type" | "size"> & {
  createdAt: number;
  /** O Zernio já confirmou a chegada do arquivo. */
  completed?: boolean;
};

type Registration = Awaited<ReturnType<typeof registerClient>>;
type Tokens = {
  access_token: string;
  refresh_token?: string;
  expiresAt: number | null;
  scope?: string;
  clientScope?: string;
};

/**
 * Um objeto por pessoa. Guarda os tokens dela (cifrados) e, por ser um so,
 * garante que duas consultas nao renovem o mesmo refresh token ao mesmo tempo.
 * O objeto `zernio-client` guarda apenas o registro do nosso servidor no Zernio.
 */
export class Connections extends DurableObject<Env> {
  private refreshing: Promise<string | null> | undefined;
  private readonly registering = new Map<string, Promise<Registration>>();

  private context() {
    return `${this.ctx.id.toString()}:zernio`;
  }

  /** Registro dinâmico (RFC 7591): o Zernio dá um client_id por endereço e escopo. */
  client(scope = ZERNIO_SCOPES): Promise<Registration> {
    const existing = this.registering.get(scope);
    if (existing) return existing;
    const promise = this.register(scope).finally(() => this.registering.delete(scope));
    this.registering.set(scope, promise);
    return promise;
  }

  private async register(scope: string): Promise<Registration> {
    const redirectUri = zernioRedirectUri(this.env.PUBLIC_URL);
    const key = scope === ZERNIO_SCOPES ? `client:${redirectUri}` : `client:${redirectUri}:${scope}`;
    const saved = await this.ctx.storage.get<Registration>(key);
    if (saved) return saved;
    const registered = await registerClient(ZERNIO_ISSUER, {
      metadata: await zernioMetadata(),
      clientMetadata: {
        client_name: "Social Insight",
        redirect_uris: [redirectUri],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      },
      scope,
    });
    await this.ctx.storage.put(key, registered);
    return registered;
  }

  async connected(): Promise<boolean> {
    return (await this.ctx.storage.get("zernio:tokens")) !== undefined;
  }

  /** O que o token atual permite. */
  async access(): Promise<Access> {
    return accessOf((await this.load())?.scope);
  }

  async publishingEnabled(): Promise<boolean> {
    return (await this.access()).publicacao === "escrever";
  }

  async commentsEnabled(): Promise<boolean> {
    return (await this.access()).comentarios === "escrever";
  }

  /** O que a pessoa escolheu: um novo login pede de novo, mesmo com o token morto. */
  async wantedAccess(): Promise<Access> {
    const current = await this.access().catch(() => NO_ACCESS);
    return union(await this.chosenAccess(), current);
  }

  private async chosenAccess(): Promise<Access> {
    const saved = (await this.ctx.storage.get<Access>("zernio:access")) ?? NO_ACCESS;
    // as duas marcas antigas continuam gravadas para a versão anterior, caso se volte a ela
    return union(saved, {
      publicacao: (await this.ctx.storage.get<boolean>("zernio:publishing")) ? "escrever" : "off",
      comentarios: (await this.ctx.storage.get<boolean>("zernio:comments")) ? "escrever" : "off",
    });
  }

  private async remember(granted: Access): Promise<void> {
    const chosen = union(await this.chosenAccess(), granted);
    await this.ctx.storage.put("zernio:access", chosen);
    if (chosen.publicacao === "escrever") await this.ctx.storage.put("zernio:publishing", true);
    // na versão anterior esta marca pede publicação junto
    if (chosen.comentarios === "escrever" && chosen.publicacao === "escrever")
      await this.ctx.storage.put("zernio:comments", true);
  }

  /** Token de acesso valido, ou null se a pessoa precisa (re)conectar. */
  async accessToken(): Promise<string | null> {
    const tokens = await this.load();
    if (!tokens) return null;
    if (tokens.expiresAt === null || tokens.expiresAt > Date.now() + 60_000) return tokens.access_token;
    this.refreshing ??= this.refresh(tokens).finally(() => (this.refreshing = undefined));
    return this.refreshing;
  }

  async disconnect(): Promise<void> {
    const tokens = await this.load();
    await this.ctx.storage.delete(["zernio:tokens", "zernio:access", "zernio:publishing", "zernio:comments"]);
    await this.ctx.storage.put("zernio:disconnectedAt", Date.now());
    // os tokens já foram apagados aqui; a revogação no Zernio é uma tentativa
    if (tokens) await this.revoke(tokens);
  }

  private async refresh(old: Tokens): Promise<string | null> {
    if (!old.refresh_token) {
      await this.ctx.storage.delete("zernio:tokens");
      return null;
    }
    try {
      const tokens = await refreshAuthorization(ZERNIO_ISSUER, {
        metadata: await zernioMetadata(),
        clientInformation: await zernioClient(this.env, old.clientScope ?? ZERNIO_SCOPES),
        refreshToken: old.refresh_token,
      });
      // um login ou uma desconexão no meio da renovação vale mais que ela
      const current = await this.load();
      if (current?.refresh_token !== old.refresh_token) return current?.access_token ?? null;
      // nunca revogar aqui: no Zernio, revogar o token antigo derruba a autorização inteira
      await this.store({
        ...tokens,
        refresh_token: tokens.refresh_token ?? old.refresh_token,
        scope: tokens.scope ?? old.scope,
        clientScope: old.clientScope,
      });
      return tokens.access_token;
    } catch (error) {
      // so apagamos quando o Zernio diz que o refresh token morreu; falha passageira mantem
      if ((error as { code?: string }).code !== "invalid_grant") throw error;
      const latest = await this.load();
      if (latest && latest.refresh_token !== old.refresh_token) return latest.access_token;
      await this.ctx.storage.delete("zernio:tokens");
      return null;
    }
  }

  /**
   * Guarda o token de um login novo. Só revoga o anterior quando ele é de outro registro (outros
   * escopos), portanto de outra autorização; no mesmo registro a revogação poderia derrubar o novo.
   */
  async save(tokens: ZernioTokens): Promise<void> {
    const previous = await this.load().catch(() => null);
    const otherClient =
      previous !== null && (previous.clientScope ?? ZERNIO_SCOPES) !== (tokens.clientScope ?? ZERNIO_SCOPES);
    if (await this.outdated(tokens, previous !== null)) {
      if (otherClient || !previous) await this.revoke(tokens);
      return;
    }
    await this.store(tokens);
    await this.remember(accessOf(tokens.scope));
    if (otherClient) await this.revoke(previous);
  }

  /** Login que ficou velho no caminho: anterior a uma desconexão, ou pede menos do que já foi escolhido. */
  private async outdated(tokens: ZernioTokens, hasToken: boolean): Promise<boolean> {
    const asked = accessOf(tokens.clientScope);
    if (reduces(NO_ACCESS, asked)) {
      const disconnectedAt = await this.ctx.storage.get<number>("zernio:disconnectedAt");
      if (tokens.startedAt !== undefined && tokens.startedAt <= (disconnectedAt ?? 0)) return true;
    }
    return hasToken && reduces(asked, await this.chosenAccess());
  }

  private async revoke(tokens: ZernioTokens): Promise<void> {
    await revokeZernio(this.env, tokens).catch(() => console.error("Zernio: revogação falhou"));
  }

  private async store(tokens: ZernioTokens): Promise<void> {
    const stored: Tokens = {
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expiresAt: tokens.expires_in ? Date.now() + tokens.expires_in * 1000 : null,
      scope: tokens.scope,
      clientScope: tokens.clientScope,
    };
    await this.ctx.storage.put(
      "zernio:tokens",
      await encrypt(this.env.TOKEN_KEY, this.context(), JSON.stringify(stored)),
    );
  }

  private async load(): Promise<Tokens | null> {
    const sealed = await this.ctx.storage.get<string>("zernio:tokens");
    if (!sealed) return null;
    const { plain, stale } = await decrypt(
      { current: this.env.TOKEN_KEY, previous: this.env.TOKEN_KEY_PREVIOUS },
      this.context(),
      sealed,
    );
    if (stale) await this.ctx.storage.put("zernio:tokens", await encrypt(this.env.TOKEN_KEY, this.context(), plain));
    return JSON.parse(plain) as Tokens;
  }

  /** No máximo READS_PER_HOUR leituras no Zernio por pessoa, abaixo do limite de 120 dele. */
  async reserveRead(): Promise<boolean> {
    const now = Date.now();
    const recent = ((await this.ctx.storage.get<number[]>("reads")) ?? []).filter((t) => t > now - 3_600_000);
    if (recent.length >= READS_PER_HOUR) return false;
    await this.ctx.storage.put("reads", [...recent, now]);
    return true;
  }

  // Só identificador, data e apelido. Métricas nunca são guardadas (regra de 48 h do LinkedIn).
  async savePost(post: SavedPost): Promise<void> {
    const key = `post:${post.urn}`;
    const known = await this.ctx.storage.get<SavedPost>(key);
    if (!known && (await this.listPosts()).length >= MAX_POSTS)
      throw new Error(`Já há ${MAX_POSTS} posts salvos. Remova algum antes.`);
    await this.ctx.storage.put(key, { ...known, ...post });
  }

  async listPosts(): Promise<SavedPost[]> {
    return [...(await this.ctx.storage.list<SavedPost>({ prefix: "post:" })).values()];
  }

  async removePost(urn: string): Promise<boolean> {
    return this.ctx.storage.delete(`post:${urn}`);
  }

  private async storedPreferences(): Promise<StoredPreferences | undefined> {
    const stored = await this.ctx.storage.get<StoredPreferences>("preferences");
    // antes o fuso não valia e vinha "UTC" por padrão: não é uma escolha
    if (stored && !stored.fusoVale && stored.fuso === "UTC") return { ...stored, fuso: undefined };
    return stored;
  }

  async getPreferences(): Promise<Preferences> {
    return mergePreferences(await this.storedPreferences(), {});
  }

  async updatePreferences(patch: Partial<Preferences>): Promise<Preferences> {
    const next = mergePreferences(await this.storedPreferences(), patch);
    await this.ctx.storage.put("preferences", { ...next, fusoVale: true });
    return next;
  }

  async saveDraft(draft: Draft): Promise<void> {
    await this.ctx.storage.put(`draft:${draft.id}`, draft);
    await this.purgeDrafts();
  }

  async listDrafts(): Promise<Draft[]> {
    const now = Date.now();
    const all = [...(await this.ctx.storage.list<Draft>({ prefix: "draft:" })).values()];
    return all.filter((draft) => !isDraftExpired(draft, now));
  }

  async saveUpload(upload: PendingUpload): Promise<void> {
    const old = await this.ctx.storage.list<PendingUpload>({ prefix: "upload:" });
    for (const [key, value] of old)
      if (value.createdAt + DRAFT_TTL_MS <= upload.createdAt) await this.ctx.storage.delete(key);
    await this.ctx.storage.put(`upload:${upload.id}`, upload);
  }

  async getUpload(id: string): Promise<PendingUpload | null> {
    return (await this.ctx.storage.get<PendingUpload>(`upload:${id}`)) ?? null;
  }

  /** Apaga os vencidos e marca o alarme para o próximo vencimento. */
  private async purgeDrafts(): Promise<void> {
    const now = Date.now();
    const pending: number[] = [];
    for (const [key, value] of await this.ctx.storage.list<Draft>({ prefix: "draft:" })) {
      if (isDraftExpired(value, now)) await this.ctx.storage.delete(key);
      else pending.push(value.expiresAt);
    }
    if (pending.length) await this.ctx.storage.setAlarm(Math.min(...pending));
  }

  async alarm(): Promise<void> {
    await this.purgeDrafts();
  }

  async getDraft(id: string): Promise<Draft | null> {
    const key = `draft:${id}`;
    const draft = await this.ctx.storage.get<Draft>(key);
    if (!draft) return null;
    if (isDraftExpired(draft, Date.now())) {
      await this.ctx.storage.delete(key);
      return null;
    }
    return draft;
  }

  async updateDraft(id: string, patch: Partial<Draft>): Promise<Draft | null> {
    const current = await this.getDraft(id);
    if (!current) return null;
    const next: Draft = { ...current, ...patch };
    await this.ctx.storage.put(`draft:${id}`, next);
    return next;
  }

  /** Reserva atomicamente o rascunho para envio; impede duas chamadas concorrentes de publicarem. */
  async claimDraft(id: string): Promise<Draft | null> {
    const current = await this.getDraft(id);
    if (!current) return null;
    const now = Date.now();
    if (!canSend(current, now)) return null;
    const next: Draft = { ...current, status: "enviando", sentAt: current.sentAt ?? now, attemptAt: now };
    await this.ctx.storage.put(`draft:${id}`, next);
    return next;
  }

  /** Reserva um agendado para alterar ou cancelar; `null` se já não está ou há outra mudança em curso. */
  async claimChange(id: string): Promise<Draft | null> {
    const current = await this.getDraft(id);
    const now = Date.now();
    if (current?.status !== "agendado" || now - (current.changingAt ?? 0) < STALE_CHANGE_MS) return null;
    return this.updateDraft(id, { changingAt: now });
  }

  /** Reserva um post com falha para reenviar: só uma aprovação passa. */
  async claimRetry(id: string, publishDay: string): Promise<Draft | null> {
    const current = await this.getDraft(id);
    if (current?.status !== "falhou") return null;
    const patch = { status: "enviando" as const, scheduledFor: undefined, publishDay, lastError: undefined };
    return this.updateDraft(id, patch);
  }

  async saveChatApproval(draftId: string, approval: ChatApproval): Promise<void> {
    await this.ctx.storage.put(`chat:${draftId}`, approval);
  }

  /** Uso único: só apaga e devolve `true` com o código, o conteúdo e o prazo certos. */
  async takeChatApproval(draftId: string, codigo: string, hash: string): Promise<boolean> {
    const key = `chat:${draftId}`;
    const saved = await this.ctx.storage.get<ChatApproval>(key);
    if (saved?.codigo !== codigo || saved.hash !== hash || saved.expiresAt <= Date.now()) return false;
    return this.ctx.storage.delete(key);
  }

  /** Uso único da aprovação do formulário: retorna false se já foi consumida. */
  async consumeApproval(approvalId: string): Promise<boolean> {
    const now = Date.now();
    const entries = await this.ctx.storage.list<number>({ prefix: "approval:" });
    for (const [key, usedAt] of entries) {
      if (usedAt < now - APPROVAL_TTL_MS) await this.ctx.storage.delete(key);
    }
    const key = `approval:${approvalId}`;
    if ((await this.ctx.storage.get<number>(key)) !== undefined) return false;
    await this.ctx.storage.put(key, now);
    return true;
  }

  async reservePublish(dayKey: string): Promise<boolean> {
    const key = `publish:${dayKey}`;
    const count = (await this.ctx.storage.get<number>(key)) ?? 0;
    if (count >= MAX_PUBLISH_PER_DAY) return false;
    await this.ctx.storage.put(key, count + 1);
    return true;
  }

  /** Conta uma ação do dia (edição, exclusão, comentário, arquivo por link); `false` no limite. */
  async reserveAction(action: LimitedAction, dayKey: string): Promise<boolean> {
    const key = `action:${action}:${dayKey}`;
    const count = (await this.ctx.storage.get<number>(key)) ?? 0;
    if (count >= DAILY_LIMITS[action]) return false;
    await this.ctx.storage.put(key, count + 1);
    return true;
  }

  async releaseAction(action: LimitedAction, dayKey: string): Promise<void> {
    const key = `action:${action}:${dayKey}`;
    const count = (await this.ctx.storage.get<number>(key)) ?? 0;
    if (count > 0) await this.ctx.storage.put(key, count - 1);
  }

  /**
   * A mesma chave para o mesmo comentário até ele dar certo: se o Zernio falhar na resposta,
   * repetir não publica outro.
   */
  async commentKey(hash: string): Promise<{ key: string; first: boolean }> {
    const now = Date.now();
    const saved = await this.ctx.storage.get<{ key: string; at: number }>(`ckey:${hash}`);
    if (saved && now - saved.at < RESEND_WINDOW_MS) return { key: saved.key, first: false };
    const key = crypto.randomUUID();
    await this.ctx.storage.put(`ckey:${hash}`, { key, at: now });
    return { key, first: true };
  }

  async forgetCommentKey(hash: string): Promise<void> {
    await this.ctx.storage.delete(`ckey:${hash}`);
  }

  async releasePublish(dayKey: string): Promise<void> {
    const key = `publish:${dayKey}`;
    const count = (await this.ctx.storage.get<number>(key)) ?? 0;
    if (count > 0) await this.ctx.storage.put(key, count - 1);
  }
}
