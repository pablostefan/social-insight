// Monta o plugin pronto para instalar, com o endereço do seu servidor, em dist/marketplace (fora do git).
// Uso: npm run plugin [-- https://social-insight.seu-subdominio.workers.dev]
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readLocal } from "./local-config.mjs";

const OUT = "dist/marketplace";
const ROOT = `${OUT}/social-insight`;
const NAME = "social-insight";

const local = readLocal();
const address = process.argv[2] ?? (local?.subdomain && `https://${NAME}.${local.subdomain}.workers.dev`);
if (!address || !URL.canParse(address) || new URL(address).protocol !== "https:") {
  console.error("Passe o endereço https do seu servidor, ou preencha o subdomain em deploy.local.json.");
  process.exit(1);
}
const url = `${new URL(address).origin}/mcp`;

const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const write = (file, value) => {
  mkdirSync(file.slice(0, file.lastIndexOf("/")), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};
const servers = (entry) => ({ mcpServers: { [NAME]: entry } });

rmSync(OUT, { recursive: true, force: true });
cpSync("plugin/skills", `${ROOT}/skills`, { recursive: true });

const { version, description, license } = read("plugin/.claude-plugin/plugin.json");
for (const dir of [".claude-plugin", ".antigravity-plugin"])
  write(`${ROOT}/${dir}/plugin.json`, read(`plugin/${dir}/plugin.json`));
write(`${ROOT}/.codex-plugin/plugin.json`, {
  ...read("plugin/.codex-plugin/plugin.json"),
  skills: "./skills/",
  mcpServers: "./mcp.json",
});
write(`${ROOT}/.mcp.json`, servers({ type: "http", url }));
write(`${ROOT}/mcp.json`, servers({ url }));
write(`${ROOT}/mcp_config.json`, servers({ serverUrl: url }));

// catálogos locais: é deles que o Claude Code e o Codex instalam
write(`${OUT}/.claude-plugin/marketplace.json`, {
  name: NAME,
  description,
  owner: { name: "Social Insight" },
  plugins: [{ name: NAME, source: `./${NAME}`, description, version, license }],
});
write(`${OUT}/.agents/plugins/marketplace.json`, {
  name: NAME,
  interface: { displayName: "Social Insight" },
  plugins: [
    {
      name: NAME,
      source: { source: "local", path: `./${NAME}` },
      policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" },
      category: "Productivity",
    },
  ],
});
console.log(`Plugin pronto em ${OUT}. Instalação: plugin/README.md`);
