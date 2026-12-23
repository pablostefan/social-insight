import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { guard } from "./auth/guard";
import { withLocalCookies } from "./auth/local-cookies";
import { rejectForeignOrigin } from "./auth/origin";
import { handleWeb } from "./auth/web";
import { allowedUserId, type Env, type Props } from "./env";
import { mcpFetch } from "./tools";

export { Connections } from "./connections";

/** O provedor cuida de /token, /register, metadados e de validar o token em /mcp. */
function provider(env: Env) {
  const resource = `${env.PUBLIC_URL}/mcp`;
  return new OAuthProvider<Env>({
    apiRoute: "/mcp",
    apiHandler: {
      fetch: (request, apiEnv, ctx) => {
        const { props } = ctx as ExecutionContext<Props>;
        // quem saiu da lista perde o acesso mesmo com um token ainda válido
        if (props.userId !== allowedUserId(apiEnv)) return new Response("Acesso negado", { status: 403 });
        return mcpFetch(request, apiEnv, props);
      },
    },
    defaultHandler: { fetch: (request, webEnv) => handleWeb(request as Request, webEnv as never) },
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/oauth/token",
    clientRegistrationEndpoint: "/oauth/register",
    clientIdMetadataDocumentEnabled: true,
    scopesSupported: ["mcp:read", "offline_access"],
    requiredScopes: ["mcp:read"],
    resourceMetadata: { resource, authorization_servers: [env.PUBLIC_URL], resource_name: "Social Insight" },
  });
}

export default {
  fetch: async (request, env, ctx) => {
    const refused = await guard(request, env);
    if (refused) return refused;
    if (new URL(request.url).pathname === "/mcp") {
      const rejected = rejectForeignOrigin(request, env.PUBLIC_URL);
      if (rejected) return rejected;
    }
    return withLocalCookies(request, env.PUBLIC_URL, (inner) => provider(env).fetch(inner, env, ctx));
  },
} satisfies ExportedHandler<Env>;
