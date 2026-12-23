/** Ferramenta `enviar_midia`: abre um envio de arquivo local ou copia um arquivo de um endereço público. */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { checkSize } from "../domain/media";
import { openRemote, putFile } from "../media/transfer";
import { ZernioError } from "../zernio/api";
import type { UploadRequest } from "../zernio/publishing";
import { type Context, guard, limited, ok, zernioPublishing } from "./shared";

const cleanName = (name: string) => name.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(-100) || "arquivo";

async function openUpload(context: Context, file: UploadRequest) {
  if (!(await context.connections.publishingEnabled()))
    throw new ZernioError(`Arquivos exigem a publicação ativada em ${context.env.PUBLIC_URL}/conexoes`);
  checkSize(file.contentType, file.size);
  const upload = await (await zernioPublishing(context)).createUpload(file);
  const { filename: name, contentType: type, size } = file;
  await context.connections.saveUpload({ id: upload.id, url: upload.url, name, type, size, createdAt: Date.now() });
  return upload;
}

async function importUrl(context: Context, address: string, name?: string) {
  // o servidor abre o endereço pedido: o limite freia quem tente mandar dados para fora por ele
  return limited(context, "importar_arquivo", () => copyRemote(context, address, name));
}

async function copyRemote(context: Context, address: string, name?: string) {
  const remote = await openRemote(address);
  const last = new URL(address).pathname.split("/").pop();
  const file = { filename: cleanName(name ?? (last || "arquivo")), contentType: remote.type, size: remote.size };
  const upload = await openUpload(context, file);
  await putFile(upload.uploadUrl, remote);
  return ok({ midia: upload.id, nome: file.filename, tipo: file.contentType, tamanho: file.size, enviado: true });
}

async function localFile(context: Context, file: UploadRequest) {
  const upload = await openUpload(context, file);
  return ok({
    midia: upload.id,
    uploadUrl: upload.uploadUrl,
    expiraEmSegundos: upload.expiresIn,
    enviado: false,
    proximoPasso:
      `Envie os bytes com PUT e o cabeçalho Content-Type: ${file.contentType} ` +
      "(ex.: curl -X PUT -H 'Content-Type: …' --upload-file arquivo 'uploadUrl'). Depois use o id em preparar_post.",
  });
}

export function registerMedia(server: McpServer, context: Context) {
  server.registerTool(
    "enviar_midia",
    {
      title: "Enviar arquivo para um post",
      description:
        "Prepara um arquivo (JPEG, PNG, GIF, PDF, DOC, DOCX, PPT, PPTX, MP4, MOV, AVI) para um post. Não publica nada. " +
        "Informe `url` (https público) OU `nome`, `tipo` (MIME) e `tamanho` em bytes de um arquivo local.",
      inputSchema: z.object({
        url: z.string().max(2000).optional(),
        nome: z.string().min(1).max(200).optional(),
        tipo: z.string().max(100).optional(),
        tamanho: z.number().int().positive().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async ({ url, nome, tipo, tamanho }) =>
      guard(async () => {
        if (url) return importUrl(context, url, nome);
        if (!nome || !tipo || !tamanho) throw new RangeError("Informe url, ou nome, tipo e tamanho do arquivo.");
        return localFile(context, { filename: cleanName(nome), contentType: tipo, size: tamanho });
      }),
  );
}
