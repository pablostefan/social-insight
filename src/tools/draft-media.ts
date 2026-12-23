/** Arquivos de um rascunho: confere o envio e, antes de publicar, se continua o mesmo. */
import type { PendingUpload } from "../connections";
import { checkMediaSet, checkSize, isOffice, kindOf, MAX_ALT_LENGTH, type Media } from "../domain/media";
import { COVER_WARNING, checkMeasures, type Measured } from "../domain/media-check";
import { inspect } from "../media/transfer";
import { ZernioError } from "../zernio/api";
import type { ZernioPublishing } from "../zernio/publishing";
import type { Context } from "./shared";

export type MediaInput = { id: string; descricao?: string; capa?: string };

function altText(value?: string): string | undefined {
  const clean = value?.replace(/\s+/g, " ").trim();
  if (clean && clean.length > MAX_ALT_LENGTH) throw new RangeError(`Descrição acima de ${MAX_ALT_LENGTH} caracteres.`);
  return clean || undefined;
}

/** Confirma a chegada uma vez só: não se sabe se o Zernio aceita confirmar de novo. */
async function complete(context: Context, api: ZernioPublishing, upload: PendingUpload): Promise<string> {
  const { url } = await api.completeUpload(upload.id).catch(() => {
    throw new ZernioError(`O arquivo ${upload.name} ainda não chegou. Faça o PUT no uploadUrl e tente de novo.`);
  });
  await context.connections.saveUpload({ ...upload, url, completed: true });
  return url;
}

/** O plano grátis da Cloudflare limita as chamadas por pedido: acima disto, não medimos. */
const MAX_MEASURED = 10;

/** Word e PowerPoint ficam fora: o Zernio só confere imagem, vídeo e PDF. */
type File = { url: string; name: string; type: string };

async function measure(api: ZernioPublishing, { url, name, type }: File, measured: boolean): Promise<Measured> {
  if (isOffice(type) || !measured) return {};
  const checked = await api.validateMedia(url);
  if (!checked.valid)
    throw new RangeError(`O Zernio recusou o arquivo ${name} (${checked.code}). Gere o arquivo de novo.`);
  return checked;
}

/** O arquivo como está guardado, conferido contra o que foi anunciado e os limites. */
async function loadFile(context: Context, api: ZernioPublishing, id: string, many = false): Promise<Media> {
  const upload = await context.connections.getUpload(id);
  if (!upload) throw new RangeError(`Arquivo ${id} desconhecido. Use enviar_midia primeiro.`);
  const url = upload.completed ? upload.url : await complete(context, api, upload);
  const measured = await measure(api, { url, name: upload.name, type: upload.type }, !many);
  const found = await inspect(url, upload.type);
  if (found.type !== upload.type || found.size !== upload.size)
    throw new RangeError(`O arquivo ${upload.name} não é o que foi anunciado (tipo ou tamanho diferente).`);
  checkSize(found.type, found.size);
  const kind = kindOf(found.type);
  const warnings = checkMeasures(upload.name, kind, found.type, measured);
  return { id: upload.id, url, name: upload.name, kind, ...found, warnings };
}

async function withCover(context: Context, api: ZernioPublishing, media: Media, id: string): Promise<Media> {
  const cover = await loadFile(context, api, id);
  if (media.kind !== "video" || cover.kind !== "image") throw new RangeError("Capa é uma imagem, só para vídeo.");
  const { name, url, sha256 } = cover;
  return { ...media, cover: { name, url, sha256 }, warnings: [...(media.warnings ?? []), COVER_WARNING] };
}

async function loadOne(context: Context, api: ZernioPublishing, input: MediaInput, many: boolean): Promise<Media> {
  const media = { ...(await loadFile(context, api, input.id, many)), altText: altText(input.descricao) };
  return input.capa ? withCover(context, api, media, input.capa) : media;
}

export async function loadMedia(context: Context, api: ZernioPublishing, inputs: MediaInput[]): Promise<Media[]> {
  const media: Media[] = [];
  for (const input of inputs) media.push(await loadOne(context, api, input, inputs.length > MAX_MEASURED));
  checkMediaSet(media);
  return media;
}

/** O endereço de envio vale por um tempo: quem o tem poderia trocar o arquivo depois da aprovação. */
export async function assertSameFiles(media: Media[] = []): Promise<void> {
  const covers = media.flatMap((m) => (m.cover ? [{ ...m.cover, type: undefined }] : []));
  for (const item of [...media, ...covers])
    if ((await inspect(item.url, item.type)).sha256 !== item.sha256)
      throw new RangeError(`O arquivo ${item.name} mudou depois do rascunho. Prepare de novo.`);
}
