/** Rede dos arquivos: conferir o que está guardado no Zernio e trazer um arquivo de um endereço público. */
import { checkPublicUrl, checkSize, kindOf, MAX_BYTES, sniffType } from "../domain/media";

const TIMEOUT_MS = 60_000;
const MAX_REDIRECTS = 3;
/** Bytes suficientes para reconhecer o tipo. */
const HEAD_BYTES = 16;

export type Inspection = { type: string; size: number; sha256: string };
export type RemoteFile = { type: string; size: number; body: ReadableStream<Uint8Array> };

async function request(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new RangeError("Não consegui acessar o arquivo.");
  }
}

const join = (chunks: Uint8Array[]) => {
  const all = new Uint8Array(chunks.reduce((total, c) => total + c.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
};

/** Lê o começo até dar para reconhecer o tipo. */
async function readHead(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < HEAD_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  return join(chunks);
}

/** Lê o arquivo inteiro em pedaços, sem guardá-lo na memória, e calcula o hash. */
export async function inspect(url: string, declared?: string): Promise<Inspection> {
  const response = await request(url, { redirect: "manual" });
  if (!response.ok || !response.body) throw new RangeError("O arquivo enviado não está mais disponível.");
  const reader = response.body.getReader();
  let chunk = await readHead(reader);
  const type = sniffType(chunk, declared);
  if (!type) throw new RangeError("O conteúdo não é imagem, documento nem vídeo aceito.");
  const max = MAX_BYTES[kindOf(type)];
  const digest = new crypto.DigestStream("SHA-256");
  const writer = digest.getWriter();
  let size = 0;
  while (chunk.length) {
    size += chunk.length;
    if (size > max) {
      await reader.cancel();
      checkSize(type, size);
    }
    await writer.write(chunk);
    chunk = (await reader.read()).value ?? new Uint8Array();
  }
  await writer.close();
  const sha256 = [...new Uint8Array(await digest.digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return { type, size, sha256 };
}

/** Segue poucos redirecionamentos, conferindo cada destino. */
async function follow(address: string): Promise<Response> {
  let url = checkPublicUrl(address);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await request(url.href, { redirect: "manual" });
    const location = response.status >= 300 && response.status < 400 ? response.headers.get("Location") : null;
    if (!location) return response;
    url = checkPublicUrl(new URL(location, url).href);
  }
  throw new RangeError("O endereço redireciona vezes demais.");
}

/** Abre um arquivo público já com tipo (pelo conteúdo) e tamanho conferidos. */
export async function openRemote(address: string): Promise<RemoteFile> {
  const response = await follow(address);
  if (!response.ok || !response.body) throw new RangeError(`O endereço respondeu ${response.status}.`);
  const size = Number(response.headers.get("Content-Length"));
  if (!size) throw new RangeError("O endereço não informa o tamanho do arquivo. Baixe e envie o arquivo.");
  const reader = response.body.getReader();
  const head = await readHead(reader);
  const type = sniffType(head, response.headers.get("Content-Type")?.split(";")[0]?.trim());
  if (!type)
    throw new RangeError(
      "O endereço não entrega imagem, documento nem vídeo aceito. Links de Dropbox, OneDrive e iCloud " +
        "abrem uma página, não o arquivo; o do Drive precisa de acesso por link.",
    );
  checkSize(type, size);
  const body = new ReadableStream<Uint8Array>({
    start: (controller) => controller.enqueue(head),
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
  return { type, size, body };
}

/** `PUT` no endereço temporário. O tamanho fixo é exigência do armazenamento e não usa memória. */
export async function putFile(uploadUrl: string, file: RemoteFile): Promise<void> {
  const fixed = new FixedLengthStream(file.size);
  const piped = file.body.pipeTo(fixed.writable);
  const [response] = await Promise.all([
    request(uploadUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: fixed.readable }),
    piped.catch(() => {
      throw new RangeError("O arquivo veio com tamanho diferente do informado.");
    }),
  ]);
  if (!response.ok) throw new RangeError("O armazenamento recusou o arquivo.");
}
