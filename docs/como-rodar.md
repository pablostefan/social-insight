# Como rodar no seu computador

Não precisa cadastrar nada: o login é pelo Zernio, e o servidor se registra nele sozinho.

1. `cp .dev.vars.example .dev.vars` e gere as duas chaves (`openssl rand -base64 32`). O `.dev.vars` não vai para o git.
2. `npm install` e `npm run dev`
3. Abra http://localhost:8788/conexoes e entre com o Zernio.
4. Na primeira vez aparece "Acesso negado" com o seu id. Coloque-o em `allowedZernioUserId`, no
   `deploy.local.json` (copie de `deploy.local.example.json`), reinicie o `npm run dev` e entre de novo.

## Ligar os programas

Os programas apontam para o servidor publicado, `https://social-insight.SEU-SUBDOMINIO.workers.dev/mcp`. As configurações valem só para este projeto.
Para testar o servidor local, troque o endereço por `http://localhost:8788/mcp` e rode `npm run dev`.

- Claude Code: `claude mcp remove social-insight` (se existir a local) e `claude mcp add --transport http social-insight https://social-insight.SEU-SUBDOMINIO.workers.dev/mcp`, depois `/mcp` para autenticar.
- Codex: copie `.codex/config.toml.example` para `.codex/config.toml` (vale em projeto marcado como confiável). Rode
  `codex mcp login social-insight` na pasta, depois `codex`. No servidor local, acrescente
  `--oauth-client-registration dcr`.
- Antigravity: copie `.agents/mcp_config.json.example` para `.agents/mcp_config.json`. Abra a pasta como workspace confiável, vá em
  Plugins > Installed > MCP Servers, clique em Authenticate, entre no navegador e cole o código no app.
- Apps do Claude (web, desktop, celular): só depois de publicar.

## Publicar na Cloudflare

Vai para a conta de `deploy.local.json`, plano grátis. As chaves de produção são geradas no primeiro
deploy, ficam só na Cloudflare e são diferentes das locais.

1. `npm install`
2. `npx wrangler login` (abre o navegador)
3. Copie `deploy.local.example.json` para `deploy.local.json` e preencha `accountId` e `subdomain`
   (https://dash.cloudflare.com, em Workers & Pages). O arquivo fica fora do git.
4. `npm run deploy`

No primeiro deploy, `allowedZernioUserId` pode ficar vazio: entre em `/conexoes`, copie o id, preencha e publique de novo.

O script confere a conta, roda os testes e o `npm audit` e só então publica. No primeiro deploy o wrangler
cria o KV, e o id fica anotado no `deploy.local.json`.

**Fica exposto na internet** (`https://social-insight.<subdominio>.workers.dev`): as páginas de login e
`/conexoes`, o registro de apps (`/oauth/register`) e o `/mcp`, que responde 401 sem token. Só o seu id do
Zernio recebe acesso. Qualquer pessoa pode registrar um app e chegar à tela de login; há limite de 30 pedidos
por minuto por IP (aproximado). Um abuso vindo de muitos IPs poderia esgotar as 1.000 gravações diárias do
KV grátis e travar logins até o dia seguinte, sem expor dados.

**Voltar atrás:** `npx wrangler rollback --config wrangler.local.jsonc --env production` (a partir do segundo deploy).
**Tirar do ar:** `npx wrangler delete --config wrangler.local.jsonc --env production` (apaga também os tokens guardados).
**Cortar acesso:** em `/conexoes`, "Remover" tira um programa e "Desconectar" tira todos e o Zernio (agendados seguem na fila do Zernio). Ou trocar `TOKEN_KEY` e `SESSION_SECRET` com
`npx wrangler secret put <NOME> --config wrangler.local.jsonc --env production`.
