/** Regras puras de arquivos do post. Os limites são nossos, iguais ou menores que os do LinkedIn. */

export type MediaKind = "image" | "video" | "document";

export type Media = {
  /** Id do envio no Zernio. */
  id: string;
  url: string;
  name: string;
  kind: MediaKind;
  type: string;
  size: number;
  sha256: string;
  altText?: string;
  /** Capa escolhida para o vídeo. */
  cover?: { name: string; url: string; sha256: string };
  /** O que não deu para conferir neste arquivo. */
  warnings?: string[];
};

const MB = 1024 * 1024;
/** O vídeo fica abaixo do LinkedIn (5 GB): o servidor relê o arquivo inteiro para conferir a aprovação. */
export const MAX_BYTES: Record<MediaKind, number> = { image: 8 * MB, document: 100 * MB, video: 100 * MB };
export const MAX_IMAGES = 20;
export const MAX_ALT_LENGTH = 300;
export const MAX_DOCUMENT_TITLE = 100;

const OLE_TYPES = ["application/msword", "application/vnd.ms-powerpoint"];
const ZIP_TYPES = [
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
];
export const isOffice = (type: string) => OLE_TYPES.includes(type) || ZIP_TYPES.includes(type);

const TYPES: Record<string, MediaKind> = {
  ...Object.fromEntries([...OLE_TYPES, ...ZIP_TYPES].map((type) => [type, "document" as const])),
  "image/jpeg": "image",
  "image/png": "image",
  "image/gif": "image",
  "application/pdf": "document",
  "video/mp4": "video",
  "video/quicktime": "video",
  "video/x-msvideo": "video",
};

export function kindOf(type: string): MediaKind {
  const kind = TYPES[type];
  if (!kind) throw new RangeError(`Tipo de arquivo não aceito: ${type}. Aceitos: ${Object.keys(TYPES).join(", ")}.`);
  return kind;
}

export function checkSize(type: string, size: number): void {
  const max = MAX_BYTES[kindOf(type)];
  if (!Number.isInteger(size) || size <= 0) throw new RangeError("O arquivo está vazio ou sem tamanho.");
  if (size > max) throw new RangeError(`Arquivo de ${size} bytes; o limite para ${type} é ${max / MB} MB.`);
}

const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));

const OLE = [0xd0, 0xcf, 0x11, 0xe0];
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const startsWith = (head: Uint8Array, magic: number[]) => magic.every((byte, i) => head[i] === byte);

/** Word e PowerPoint só mostram o contêiner: vale o tipo anunciado, se o contêiner for o dele. */
const isDeclaredOffice = (head: Uint8Array, declared: string) =>
  (startsWith(head, OLE) && OLE_TYPES.includes(declared)) || (startsWith(head, ZIP) && ZIP_TYPES.includes(declared));

/** Tipo pelo conteúdo (primeiros bytes), não pelo nome. */
export function sniffType(head: Uint8Array, declared = ""): string | null {
  if (isDeclaredOffice(head, declared)) return declared;
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head[0] === 0x89 && ascii(head, 1, 4) === "PNG") return "image/png";
  if (ascii(head, 0, 4) === "GIF8") return "image/gif";
  if (ascii(head, 0, 5) === "%PDF-") return "application/pdf";
  if (ascii(head, 4, 8) === "ftyp") return ascii(head, 8, 12) === "qt  " ? "video/quicktime" : "video/mp4";
  if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 12) === "AVI ") return "video/x-msvideo";
  return null;
}

/** O LinkedIn leva um tipo só por post: várias imagens, um vídeo ou um documento. */
export function checkMediaSet(media: Media[]): void {
  const kinds = new Set(media.map((m) => m.kind));
  if (kinds.size > 1) throw new RangeError("Um post leva só imagens, um vídeo ou um documento, sem misturar.");
  if (media.length > 1 && !kinds.has("image")) throw new RangeError("Só um vídeo ou um documento por post.");
  if (media.length > MAX_IMAGES) throw new RangeError(`No máximo ${MAX_IMAGES} imagens por post.`);
}

const BLOCKED_HOST = /(^|\.)(localhost|local|internal|home\.arpa|test|invalid|onion)$/;

/** Endereço que o servidor aceita buscar: https, porta padrão, nome público (nunca IP). */
export function checkPublicUrl(value: string): URL {
  const url = URL.canParse(value) ? new URL(value) : null;
  const host = url?.hostname.replace(/\.$/, "") ?? "";
  const isIp = host.startsWith("[") || /^[\d.]+$/.test(host);
  if (url?.protocol !== "https:" || url.username || url.password || url.port || isIp)
    throw new RangeError("Use um endereço https público, sem usuário, porta ou IP.");
  if (!host.includes(".") || BLOCKED_HOST.test(host)) throw new RangeError("Esse endereço não é público.");
  return url;
}
