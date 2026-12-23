/** Programas autorizados a usar este servidor: listar e remover o acesso. */
import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";

export type Program = { grantId: string; name: string; since: number };

async function grantsOf(oauth: OAuthHelpers, userId: string) {
  const all = [];
  let cursor: string | undefined;
  do {
    const page = await oauth.listUserGrants(userId, cursor ? { cursor } : {});
    all.push(...page.items);
    cursor = page.cursor;
  } while (cursor);
  return all;
}

async function nameOf(oauth: OAuthHelpers, clientId: string) {
  const client = await oauth.lookupClient(clientId).catch(() => null);
  return client?.clientName ?? clientId;
}

export async function listPrograms(oauth: OAuthHelpers, userId: string): Promise<Program[]> {
  const grants = await grantsOf(oauth, userId);
  return Promise.all(
    grants.map(async (g) => ({ grantId: g.id, name: await nameOf(oauth, g.clientId), since: g.createdAt })),
  );
}

export async function revokeAllPrograms(oauth: OAuthHelpers, userId: string) {
  for (const grant of await grantsOf(oauth, userId)) await oauth.revokeGrant(grant.id, userId);
}
