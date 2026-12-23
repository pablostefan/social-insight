// Publica na Cloudflare, só na conta de deploy.local.json. Uso: npm run deploy
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GENERATED, readLocal, rememberKv, writeConfig } from "./local-config.mjs";

const SECRETS = ["TOKEN_KEY", "SESSION_SECRET"];

const stop = (message) => {
  console.error(`\nDeploy cancelado: ${message}`);
  process.exit(1);
};

const local = readLocal();
if (!local?.accountId) stop("copie deploy.local.example.json para deploy.local.json e preencha");
const subdomain = process.argv[2] ?? local.subdomain;
if (!subdomain || !/^[a-z0-9-]+$/.test(subdomain))
  stop("preencha o subdomínio em deploy.local.json (painel da Cloudflare, em Workers & Pages)");

// a variável de ambiente ganha do account_id do arquivo, por isso é conferida e fixada aqui
const fromEnv = process.env.CLOUDFLARE_ACCOUNT_ID;
if (fromEnv && fromEnv !== local.accountId) stop("CLOUDFLARE_ACCOUNT_ID aponta para outra conta");
const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: local.accountId };
writeConfig(local);

const run = (command, args) => execFileSync(command, args, { env, stdio: "inherit" });
const production = ["--config", GENERATED, "--env", "production"];

run("npm", ["run", "check"]);
run("npm", ["audit", "--audit-level=high"]);

// chaves de produção: geradas só se faltarem, nunca iguais às locais, nunca mostradas
const list = spawnSync("npx", ["wrangler", "secret", "list", "--format", "json", ...production], {
  env,
  encoding: "utf8",
});
let existing = [];
if (list.status === 0) existing = JSON.parse(list.stdout).map((secret) => secret.name);
// só "Worker não encontrado" segue (primeiro deploy); outra falha cancela, para não trocar chaves por engano
else if (!/Worker "social-insight"[^\n]*not found/.test(`${list.stdout}${list.stderr}`))
  stop(`não consegui listar os segredos (faça npx wrangler login)\n${list.stderr}`);
const missing = SECRETS.filter((name) => !existing.includes(name));

const folder = mkdtempSync(join(tmpdir(), "si-"));
try {
  const args = ["wrangler", "deploy", ...production];
  args.push("--var", `PUBLIC_URL:https://social-insight.${subdomain}.workers.dev`);
  if (missing.length) {
    const file = join(folder, "secrets.json");
    const values = Object.fromEntries(missing.map((name) => [name, randomBytes(32).toString("base64")]));
    writeFileSync(file, JSON.stringify(values), { mode: 0o600 });
    args.push("--secrets-file", file);
  }
  run("npx", args);
  rememberKv(local);
} finally {
  rmSync(folder, { recursive: true, force: true });
}
