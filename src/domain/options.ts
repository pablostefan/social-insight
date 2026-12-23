/** Opções de um post novo: repost, enquete e prévia de link. Regras puras. */
import { describeVisibility, type Visibility } from "./audience";
import { checkLength } from "./text";

export const POLL_DURATIONS = { 1: "ONE_DAY", 3: "THREE_DAYS", 7: "SEVEN_DAYS", 14: "FOURTEEN_DAYS" } as const;
export const MAX_POLL_QUESTION = 140;
export const MAX_POLL_OPTION = 30;

export type Poll = {
  question: string;
  options: string[];
  duration: (typeof POLL_DURATIONS)[keyof typeof POLL_DURATIONS];
};
export type Destination = { name: string; organizationUrn?: string };
export type PostOptions = Visibility & {
  reshareUrl?: string;
  disableLinkPreview?: boolean;
  poll?: Poll;
  /** Só quando o mesmo post sai em mais de um lugar. */
  destinations?: Destination[];
};

export type PollInput = { pergunta: string; opcoes: string[]; duracao_dias?: number };

/** Enquete em uma linha e sem "|", que separa os campos da prévia. */
function pollText(text: string, max: number, what: string): string {
  const clean = checkLength(text, max, what);
  if (/[\n\t|]/.test(clean)) throw new RangeError(`${what} não pode ter quebra de linha nem "|".`);
  return clean;
}

export function buildPoll({ pergunta, opcoes, duracao_dias = 7 }: PollInput): Poll {
  const duration = POLL_DURATIONS[duracao_dias as keyof typeof POLL_DURATIONS];
  if (!duration) throw new RangeError("A enquete dura 1, 3, 7 ou 14 dias.");
  if (opcoes.length < 2 || opcoes.length > 4) throw new RangeError("A enquete leva de 2 a 4 opções.");
  return {
    question: pollText(pergunta, MAX_POLL_QUESTION, "A pergunta da enquete"),
    options: opcoes.map((o) => pollText(o, MAX_POLL_OPTION, "Cada opção da enquete")),
    duration,
  };
}

const RESHARE_URN = /^urn:li:(share|ugcPost|groupPost):[0-9-]{10,60}$/;

/** Link de post do LinkedIn ou URN share, ugcPost ou groupPost. */
export function checkReshare(value: string): string {
  const clean = value.trim();
  if (RESHARE_URN.test(clean)) return clean;
  const url = URL.canParse(clean) ? new URL(clean) : null;
  const linkedin = url?.protocol === "https:" && /(^|\.)linkedin\.com$/.test(url.hostname);
  if (!linkedin || !/^\/(posts|feed\/update)\//.test(url.pathname))
    throw new RangeError("Para repostar, use o link do post do LinkedIn ou o URN share/ugcPost/groupPost.");
  return clean;
}

/** O que o LinkedIn não deixa combinar. */
export function checkOptions(post: PostOptions & { text: string; media?: unknown[] }): void {
  const hasMedia = Boolean(post.media?.length);
  if (post.poll && (hasMedia || post.reshareUrl)) throw new RangeError("Enquete não leva arquivo nem repost.");
  if (post.reshareUrl && hasMedia) throw new RangeError("Repost não leva arquivo.");
  if (post.disableLinkPreview && (hasMedia || post.reshareUrl || !/https?:\/\//.test(post.text)))
    throw new RangeError("Desativar a prévia só vale para texto com um link, sem arquivo nem repost.");
}

export function describeOptions(options: PostOptions): string[] {
  const { reshareUrl, disableLinkPreview, poll } = options;
  const days = Object.entries(POLL_DURATIONS).find(([, value]) => value === poll?.duration)?.[0];
  return [
    ...describeVisibility(options),
    reshareUrl && `Repost de: ${reshareUrl}`,
    poll && `Enquete (${days} dias): ${poll.question} [${poll.options.join(" / ")}]`,
    disableLinkPreview && "Sem prévia de link",
  ].filter((part): part is string => Boolean(part));
}
