/** `link_de_envio`, só reserva do `enviar_midia`: a pessoa sobe os arquivos numa página do Zernio e eles viram ids de `preparar_post`. */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { checkSize } from "../domain/media";
import { ZernioError } from "../zernio/api";
import type { UploadLink } from "../zernio/published";
import { type Context, guard, ok, zernioPublishing } from "./shared";

async function register(context: Context, link: UploadLink) {
  const files = [];
  for (const [index, file] of link.files.entries()) {
    checkSize(file.mimeType, file.size);
    const upload = { id: `${link.id}-${index + 1}`, url: file.url, name: file.filename.slice(-100) };
    const meta = { type: file.mimeType, size: file.size, createdAt: Date.now(), completed: true };
    await context.connections.saveUpload({ ...upload, ...meta });
    files.push({ midia: upload.id, nome: upload.name, tipo: meta.type, tamanho: meta.size });
  }
  return files;
}

async function open(context: Context) {
  const link = await (await zernioPublishing(context)).createUploadLink();
  return ok({
    link: link.id,
    endereco: link.uploadUrl,
    validoAte: link.expiresAt,
    proximoPasso: "Dê o endereço ao dono. Depois que enviar os arquivos, chame link_de_envio com este link.",
  });
}

async function read(context: Context, id: string) {
  const link = await (await zernioPublishing(context)).uploadLink(id);
  if (link.status !== "completed")
    return ok({ link: link.id, situacao: link.status === "pending" ? "aguardando o envio" : "vencido" });
  return ok({ link: link.id, arquivos: await register(context, link), proximoPasso: "Use os ids em preparar_post." });
}

export function registerLinkUpload(server: McpServer, context: Context) {
  server.registerTool(
    "link_de_envio",
    {
      title: "Link para enviar arquivos (reserva)",
      description:
        "Só use se o envio normal (arquivo anexado no chat e enviar_midia) falhar. " +
        "Sem `link`, cria uma página de envio (vale 30 minutos, um envio só). Com `link`, confere o envio e " +
        "devolve os ids dos arquivos. Não publica nada.",
      inputSchema: z.object({ link: z.string().min(1).max(100).optional() }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async ({ link }) =>
      guard(async () => {
        if (!(await context.connections.publishingEnabled()))
          throw new ZernioError(`Arquivos exigem a publicação ativada em ${context.env.PUBLIC_URL}/conexoes`);
        return link ? read(context, link) : open(context);
      }),
  );
}
