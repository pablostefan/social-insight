/** Programas autorizados a usar este servidor: listar e remover o acesso. */
import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { escapeHtml } from "./http";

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

export function programsSection(programs: Program[], csrf: string): string {
  const rows = programs.map(
    (p) => `<form method="post" action="/conexoes/programas/remover">
<input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="grant" value="${escapeHtml(p.grantId)}">
<div class="actions"><span>${escapeHtml(p.name)} (desde ${new Date(p.since * 1000).toISOString().slice(0, 10)})</span>
<button class="secondary">Remover</button></div></form>`,
  );
  const body = rows.length ? rows.join("") : `<p class="muted">Nenhum programa autorizado.</p>`;
  return `<section class="card"><h2>Programas autorizados</h2>${body}</section>`;
}
