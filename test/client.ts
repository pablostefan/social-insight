/** Cliente MCP de verdade, que responde o formulário como a pessoa responderia. */
import { exports } from "cloudflare:workers";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { call, claudeToken, cookiesOf, form, locationOf, ORIGIN, webLogin } from "./harness";

export type Answer = {
  action: "accept" | "decline" | "cancel";
  content?: Record<string, string>;
  /** Demora da pessoa para responder. */
  afterMs?: number;
};
export type Result = { isError?: boolean; content: { text: string }[]; structuredContent?: Record<string, unknown> };
export const APPROVE: Answer = { action: "accept", content: { decisao: "Publicar" } };
export const forms: string[] = [];

export async function connect(answer: Answer | null = APPROVE) {
  const token = await claudeToken();
  const client = new Client(
    { name: "cliente-teste", version: "0.1.0" },
    { capabilities: answer ? { elicitation: { form: {} } } : {}, versionNegotiation: { mode: "auto" } },
  );
  if (answer)
    client.setRequestHandler("elicitation/create", async (request) => {
      forms.push((request.params as { message: string }).message);
      const { afterMs, ...response } = answer;
      if (afterMs) await new Promise((done) => setTimeout(done, afterMs));
      return response;
    });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
      fetch: (input, init) => exports.default.fetch(new Request(input, init)),
    }),
  );
  const run = async (name: string, args: Record<string, unknown> = {}) =>
    (await client.callTool({ name, arguments: args })) as Result;
  const prepare = async (args: Record<string, unknown>) => {
    const result = await run("preparar_post", args);
    return (result.structuredContent as { rascunho: { id: string } }).rascunho.id;
  };
  return { run, prepare };
}

export const textOf = (result: Result) => result.content[0]?.text ?? "";

export async function enable(choice: Record<string, string>) {
  const { session, csrf } = await webLogin();
  const start = await call("/conexoes/permissoes", form({ csrf, ...choice }, session));
  return { session: cookiesOf(await finishLogin(start, locationOf(start))), csrf };
}

/** A volta do Zernio para o /callback, com o cookie do login iniciado. */
export const finishLogin = (start: Response, to: URL) =>
  call(`/callback?code=zer-code&state=${to.searchParams.get("state")}`, { headers: { Cookie: cookiesOf(start) } });

export const enableWrite = () => enable({ publicacao: "on" });
export const enableComments = () => enable({ publicacao: "on", comentarios: "on" });
