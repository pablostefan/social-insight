/** Marcações de pessoas e empresas (docs/mencoes.md). Sem rede nem MCP. */

export type MentionRequest = { token: string; url: string };
export type ResolvedMention = MentionRequest & { name: string; format: string };

const LINK_MENTION = /@\[(https:\/\/[^\]\s]+)\]/g;
const LINKEDIN_HOSTS = new Set(["linkedin.com", "www.linkedin.com"]);
/** Caracteres do formato de texto do LinkedIn que ainda não testamos num post real. */
const RESERVED = /[|{}@[\]()<>\\*_~`]|#(?![\p{L}\p{N}_])/gu;

/**
 * Remove query/âncora, decodifica uma única vez e recusa URLs codificadas duas vezes ou inválidas.
 */
export function validateMentionUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new RangeError("Link de menção inválido.");
  }
  if (parsed.protocol !== "https:") throw new RangeError("O link de menção deve usar https.");
  parsed.search = "";
  parsed.hash = "";
  let decoded: string;
  try {
    decoded = decodeURIComponent(parsed.href);
  } catch {
    throw new RangeError("Link de menção com codificação inválida.");
  }
  if (/%[0-9a-f]{2}/i.test(decoded)) throw new RangeError("Link de menção parece codificado duas vezes.");
  return decoded;
}

function profileUrl(raw: string): string {
  const url = validateMentionUrl(raw);
  const { hostname, pathname } = new URL(url);
  if (!LINKEDIN_HOSTS.has(hostname) || !/^\/(in|company|school|showcase)\/[^/]+/.test(pathname))
    throw new RangeError(
      "Só dá para marcar links de perfil (/in/) ou de página (/company/, /school/, /showcase/) do LinkedIn.",
    );
  return url;
}

/** Só aceita `@[link]`: nome escrito à mão seria um nome deduzido. */
export function findMentions(text: string): MentionRequest[] {
  if (text.replace(LINK_MENTION, "").includes("@["))
    throw new RangeError("Para marcar, escreva @[link do perfil ou da empresa]. Sem o link, escreva só o nome.");
  return [...text.matchAll(LINK_MENTION)].map((m) => ({ token: m[0], url: profileUrl(m[1] ?? "") }));
}

/** `content` é o que vai para o Zernio; `preview` é o que a pessoa lê. */
export function applyMentions(text: string, mentions: ResolvedMention[]) {
  let content = text;
  let preview = text;
  for (const { token, format, name } of mentions) {
    content = content.replaceAll(token, () => format);
    preview = preview.replaceAll(token, () => `@${name.replaceAll("|", "¦")}`);
  }
  return { content, preview };
}

/** Páginas cuja marcação por link a documentação do Zernio não cita. */
export const marksSchoolOrShowcase = (text: string): boolean =>
  findMentions(text).some(({ url }) => /^\/(school|showcase)\//.test(new URL(url).pathname));

/** Troca a marcação já resolvida (`@[Nome](urn:li:...)`) pelo que a pessoa lê. */
export const readableMentions = (text: string): string =>
  text.replace(/@\[([^\]]*)\]\(urn:li:[^)\s]*\)/g, (_all, name: string) => `@${name.replaceAll("|", "¦")}`);

export function reservedCharacters(text: string): string[] {
  return [...new Set(text.replace(LINK_MENTION, "").match(RESERVED) ?? [])];
}
