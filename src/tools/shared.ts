import type { Connections } from "../connections";
import { DAILY_LIMITS, type LimitedAction, utcDayKey } from "../domain/drafts";
import { dateOf, HOW_TO_GET_URN, parsePostUrn, type SavedPost } from "../domain/posts";
import type { Env, Props } from "../env";
import { expandShortLink } from "../linkedin/shortlink";
import { type Metrics, ZernioApi, ZernioError } from "../zernio/api";
import { ZernioEngagement } from "../zernio/engagement";
import { ZernioRejected } from "../zernio/publishing";

export type Context = { env: Env; connections: DurableObjectStub<Connections> };

export const contextFor = (env: Env, props: Props): Context => ({
  env,
  connections: env.CONNECTIONS.get(env.CONNECTIONS.idFromName(props.userId)),
});

export const READ_ONLY = { readOnlyHint: true, openWorldHint: true };

export const ok = (value: Record<string, unknown>) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value) }],
  structuredContent: value,
});

export const fail = (message: string) => ({
  content: [{ type: "text" as const, text: message }],
  isError: true as const,
});

/** Erros que o modelo pode corrigir viram `isError`; o resto sobe como erro do servidor. */
export async function guard<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ZernioError || error instanceof RangeError) return fail(error.message);
    throw error;
  }
}

async function accessToken({ env, connections }: Context) {
  const token = await connections.accessToken();
  if (!token) throw new ZernioError(`Conecte o Zernio em ${env.PUBLIC_URL}/conexoes`);
  return token;
}

const AREAS = {
  publicacao: { name: "Publicações", off: "Publicação desativada", write: "Ler e publicar" },
  comentarios: { name: "Comentários", off: "Comentários desativados", write: "Ler e responder" },
};

/** Recusa antes de chamar o Zernio quando o nível escolhido em /conexoes não basta. */
export async function assertCan(
  context: Context,
  area: keyof typeof AREAS,
  level: "ler" | "escrever" = "escrever",
  offMessage = AREAS[area].off,
) {
  const granted = (await context.connections.access())[area];
  if (granted === "escrever" || granted === level) return;
  const { name, write } = AREAS[area];
  const where = `${context.env.PUBLIC_URL}/conexoes`;
  if (granted === "off") throw new ZernioError(`${offMessage}. Ative em ${where}`);
  throw new ZernioError(`${name} está em "Ler": esta ação escreve e foi recusada. Mude para "${write}" em ${where}`);
}

export async function zernio(context: Context) {
  const api = new ZernioApi(await accessToken(context), () => context.connections.reserveRead());
  return { api, accountId: await api.linkedInAccountId() };
}

export async function zernioPublishing(context: Context) {
  return new ZernioEngagement(await accessToken(context), () => context.connections.reserveRead());
}

/** Só os campos que vieram; o que faltou fica `null`, nunca zero. */
export const firstRow = ({ rows }: Metrics) => rows[0]?.metrics ?? {};

/** URN direto do texto ou, num `lnkd.in`, do endereço para onde ele aponta. */
export const findPostUrn = async (input: string) => parsePostUrn(input) ?? parsePostUrn(await expandShortLink(input));

/** Aceita apelido salvo, URN, código de incorporação ou link. */
export async function resolvePost(input: string, saved: SavedPost[]): Promise<SavedPost> {
  const byName = saved.find((p) => p.nickname?.toLowerCase() === input.trim().toLowerCase());
  if (byName) return byName;
  const urn = await findPostUrn(input);
  if (!urn) throw new RangeError(`Não achei o identificador do post em "${input}". ${HOW_TO_GET_URN}`);
  return saved.find((p) => p.urn === urn) ?? { urn };
}

export const describePost = (post: SavedPost) => ({
  urn: post.urn,
  apelido: post.nickname ?? null,
  data: dateOf(post),
  dataEstimada: post.publishedAt === undefined,
  temTexto: post.text !== undefined,
  ficha: post.traits ?? null,
});

export const CLICKS_NOTE =
  "Cliques em link só existem em página de empresa no Zernio; em perfil pessoal, 0 é convertido para null.";

/** Gasta uma vaga do limite diário e age; a vaga volta quando o Zernio recusa com certeza. */
export async function limited<T>(context: Context, action: LimitedAction, act: () => Promise<T>) {
  const day = utcDayKey(Date.now());
  if (!(await context.connections.reserveAction(action, day)))
    return fail(`Limite diário de ${DAILY_LIMITS[action]} para "${action}" atingido. Volte amanhã (UTC).`);
  try {
    return await act();
  } catch (error) {
    if (error instanceof ZernioRejected) await context.connections.releaseAction(action, day);
    throw error;
  }
}
