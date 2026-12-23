// Junta o wrangler.jsonc (genérico, no git) com o deploy.local.json (seu, fora do git).
import { existsSync, readFileSync, writeFileSync } from "node:fs";

export const GENERATED = "wrangler.local.jsonc";
const LOCAL = "deploy.local.json";

/** `null` se a pessoa ainda não criou o arquivo local. */
export const readLocal = () => (existsSync(LOCAL) ? JSON.parse(readFileSync(LOCAL, "utf8")) : null);

// os comentários do wrangler.jsonc ocupam linhas inteiras
const parse = (file) => JSON.parse(readFileSync(file, "utf8").replace(/^\s*\/\/.*$/gm, ""));

export function writeConfig(local) {
  const config = parse("wrangler.jsonc");
  if (local.accountId) config.account_id = local.accountId;
  for (const env of [config, config.env.production])
    env.vars.ALLOWED_ZERNIO_USER_ID = local.allowedZernioUserId ?? "";
  // aprovação escrita no chat: só com "aprovacaoNoChat": true no arquivo local
  if (local.aprovacaoNoChat === true) config.env.production.vars.APROVACAO_NO_CHAT = "sim";
  if (local.kvNamespaceId) config.env.production.kv_namespaces[0].id = local.kvNamespaceId;
  writeFileSync(GENERATED, `${JSON.stringify(config, null, 2)}\n`);
}

/** Guarda o id do KV criado no primeiro deploy, para os próximos usarem o mesmo. */
export function rememberKv(local) {
  const id = parse(GENERATED).env.production.kv_namespaces[0].id;
  if (id && id !== local.kvNamespaceId)
    writeFileSync(LOCAL, `${JSON.stringify({ ...local, kvNamespaceId: id }, null, 2)}\n`);
}
