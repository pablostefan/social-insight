/** Arquivos de um rascunho: confere o envio e, antes de publicar, se continua o mesmo. */
import type { PendingUpload } from "../connections";
import { checkMediaSet, checkSize, kindOf, MAX_ALT_LENGTH, type Media } from "../domain/media";
import { inspect } from "../media/transfer";
import { ZernioError } from "../zernio/api";
import type { ZernioPublishing } from "../zernio/publishing";
import type { Context } from "./shared";

export type MediaInput = { id: string; descricao?: string };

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

async function loadOne(context: Context, api: ZernioPublishing, input: MediaInput): Promise<Media> {
  const upload = await context.connections.getUpload(input.id);
  if (!upload) throw new RangeError(`Arquivo ${input.id} desconhecido. Use enviar_midia primeiro.`);
  const url = upload.completed ? upload.url : await complete(context, api, upload);
  const found = await inspect(url);
  if (found.type !== upload.type || found.size !== upload.size)
    throw new RangeError(`O arquivo ${upload.name} não é o que foi anunciado (tipo ou tamanho diferente).`);
  checkSize(found.type, found.size);
  return {
    id: upload.id,
    url,
    name: upload.name,
    kind: kindOf(found.type),
    ...found,
    altText: altText(input.descricao),
  };
}

export async function loadMedia(context: Context, api: ZernioPublishing, inputs: MediaInput[]): Promise<Media[]> {
  const media: Media[] = [];
  for (const input of inputs) media.push(await loadOne(context, api, input));
  checkMediaSet(media);
  return media;
}

/** O endereço de envio vale por um tempo: quem o tem poderia trocar o arquivo depois da aprovação. */
export async function assertSameFiles(media: Media[] = []): Promise<void> {
  for (const item of media)
    if ((await inspect(item.url)).sha256 !== item.sha256)
      throw new RangeError(`O arquivo ${item.name} mudou depois do rascunho. Prepare de novo.`);
}
