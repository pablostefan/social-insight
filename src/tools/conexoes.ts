import type { McpServer } from "@modelcontextprotocol/server";
import type { Env, Props } from "../env";
import { ok } from "./shared";

export function registerConexoes(server: McpServer, env: Env, props: Props) {
  server.registerTool(
    "conexoes",
    {
      title: "Ver conexões",
      description: "Mostra quem está logado, se o Zernio está conectado e onde conectar.",
      annotations: { readOnlyHint: true },
    },
    async () => {
      const connections = env.CONNECTIONS.get(env.CONNECTIONS.idFromName(props.userId));
      const access = await connections.access();
      const value = {
        usuario: props.login,
        zernio: (await connections.connected()) ? "conectado" : "não conectado",
        publicacao: { off: "desativada", ler: "só leitura", escrever: "ativa" }[access.publicacao],
        comentarios: { off: "desativados", ler: "só leitura", escrever: "ativos" }[access.comentarios],
        gerenciar: `${env.PUBLIC_URL}/conexoes`,
      };
      return { ...ok(value), content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] };
    },
  );
}
