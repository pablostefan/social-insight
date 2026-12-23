import { createMcpHandler, createRequestStateCodec, McpServer } from "@modelcontextprotocol/server";
import { ELICIT_TTL_SECONDS } from "../domain/drafts";
import type { Env, Props } from "../env";
import type { ElicitationState } from "./approval";
import { registerConexoes } from "./conexoes";
import { registerMedia } from "./media";
import { registerPeriod } from "./period";
import { registerPosts } from "./posts";
import { registerPreferences } from "./preferences";
import { registerPublishing } from "./publishing";
import { registerSchedule } from "./schedule";
import { contextFor } from "./shared";

/** As ferramentas que o modelo enxerga. Uma instância por pedido, já presa à pessoa logada. */
export function buildServer(env: Env, props: Props, era: "legacy" | "modern" = "modern"): McpServer {
  const codec = createRequestStateCodec<ElicitationState>({
    key: env.SESSION_SECRET,
    ttlSeconds: ELICIT_TTL_SECONDS,
  });
  const server = new McpServer(
    { name: "social-insight", version: "0.1.0" },
    { requestState: { verify: codec.verify } },
  );
  registerConexoes(server, env, props);
  const context = contextFor(env, props);
  registerPeriod(server, context);
  registerPosts(server, context);
  registerPreferences(server, context);
  registerPublishing(server, context, props, { era, codec });
  registerSchedule(server, context, props, { era, codec });
  registerMedia(server, context);
  return server;
}

export function mcpFetch(request: Request, env: Env, props: Props): Promise<Response> {
  return createMcpHandler(({ era }) => buildServer(env, props, era)).fetch(request);
}
