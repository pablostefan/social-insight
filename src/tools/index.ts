import { createMcpHandler, createRequestStateCodec, McpServer } from "@modelcontextprotocol/server";
import { ELICIT_TTL_SECONDS } from "../domain/drafts";
import type { Env, Props } from "../env";
import type { ElicitationState } from "./approval";
import { registerAutoReply } from "./auto-reply";
import { registerComments } from "./comments";
import { registerComparison } from "./comparison";
import { registerConexoes } from "./conexoes";
import { registerCorrections } from "./corrections";
import { registerEngagement } from "./engagement";
import { registerExperiment } from "./experiment";
import { registerImport } from "./import";
import { registerLinkUpload } from "./link-upload";
import { registerMedia } from "./media";
import { registerPage } from "./page";
import { registerPeriod } from "./period";
import { registerPosts } from "./posts";
import { registerPreferences } from "./preferences";
import { registerProfile } from "./profile";
import { registerPublished } from "./published";
import { registerPublishing } from "./publishing";
import { registerRetry } from "./retry";
import { registerReview } from "./review";
import { registerSchedule } from "./schedule";
import { contextFor } from "./shared";
import { registerTiming } from "./timing";
import { registerTraits } from "./traits";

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
  registerTraits(server, context);
  registerComparison(server, context);
  registerExperiment(server, context);
  registerPreferences(server, context);
  registerProfile(server, context);
  registerReview(server, context);
  registerCorrections(server, context);
  registerPublishing(server, context, props, { era, codec });
  registerSchedule(server, context, props, { era, codec });
  registerMedia(server, context);
  registerLinkUpload(server, context);
  registerRetry(server, context, props, { era, codec });
  registerPublished(server, context, props, { era, codec });
  registerImport(server, context);
  registerTiming(server, context);
  registerComments(server, context, props, { era, codec });
  registerEngagement(server, context, props, { era, codec });
  registerAutoReply(server, context, props, { era, codec });
  registerPage(server, context);
  return server;
}

export function mcpFetch(request: Request, env: Env, props: Props): Promise<Response> {
  return createMcpHandler(({ era }) => buildServer(env, props, era)).fetch(request);
}
