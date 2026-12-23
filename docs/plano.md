# Plano do MCP

> **Documento antigo:** descreve a primeira versão, só de leitura. O estado atual está em `ESTADO.md` e `docs/publicacao.md`.

Versão para as ferramentas de código do plano aprovado em 2026-12-22
(original: https://claude.ai/artifact/TJTNuWsvB3jVsUsCbq4HD1). Se divergirem, vale este arquivo.

## Objetivo e escopo

MCP remoto em TypeScript na Cloudflare, só com o Zernio, só para o dono, no Claude, Codex e Antigravity.
Fora: coleta diária, Reportei, outras redes, outros usuários.

**Fase futura (não construir agora):** virar um plugin com configurações próprias e publicar pelo Zernio.
Publicar pede os escopos `posts:read` e `posts:write` e nova autorização. Posts publicados pelo Zernio têm o
texto em `GET /v1/posts` (`content`), salvo se a conta não retiver conteúdo; posts importados de perfil
pessoal vêm sem texto (https://docs.zernio.com/analytics/sync-external-posts). Nada disso foi testado.

| Ferramenta | Faz | Escreve? |
| --- | --- | --- |
| `conexoes` | Estado da conexão | não |
| `resumo_do_periodo` | Totais, seguidores e soma dos posts salvos do período | não |
| `serie_diaria` | Impressões e seguidores por dia; alcance até 31 dias | não |
| `desempenho_post`, `comparar_posts` | Acumulado de posts (até 10) | não |
| `salvar_post`, `listar_posts`, `remover_post` | Memória de posts (identificador, data, apelido, texto opcional, origem) | só no nosso banco |

## Arquitetura

| Ligação | Autoriza | Token |
| --- | --- | --- |
| Programa de IA → nosso MCP | nosso servidor OAuth 2.1 (PKCE, CIMD e DCR) | no programa |
| Pessoa → nosso servidor → Zernio (API REST v2) | Zernio, `accounts:read analytics:read` | cifrado em Durable Object |

Um login só: o Zernio autoriza as métricas e diz quem é a pessoa (`sub` em `/api/oauth/userinfo`, lido com o
token que o próprio servidor recebeu). A chave é a pessoa, não o workspace, que pode ter vários membros.
Hoje só entra quem está em `ALLOWED_ZERNIO_USER_ID`. Não testado com o Zernio real.

Streamable HTTP, um servidor por pedido; o SDK atende a especificação 2026-07-28 e as de 2025.

## Limites conhecidos

- Dias em UTC. Somar alcance diário não dá o alcance do período.
- Métricas de post: só o total desde a publicação. O Zernio não lista os posts de perfil pessoal.
- Cliques em link no perfil pessoal: a API do Zernio só mede em página de empresa e devolve `0` em perfil pessoal; `normalizePostMetrics` converte `0` em `null` (`src/domain/posts.ts`) e preserva valores positivos.
- A data tirada do URN é a de criação: num post agendado, difere da publicação. Informar `publicado_em`.

## Identificador do post

`share` ou `ugcPost`, por URN, link que o contenha ou código de "Incorporar publicação" (a confirmar com o dono).
Um link curto `lnkd.in` também serve: o servidor lê só o `Location` do redirecionamento, sem abrir a página
(2026-12-22, ver `docs/decisoes.md`). Os termos do LinkedIn restringem acesso automatizado
(https://www.linkedin.com/legal/user-agreement, não relidos: a página bloqueia leitura automática).

## Segurança

| Item | Situação |
| --- | --- |
| Metadados do recurso, PKCE, 401 que aponta o login | testado com simulação |
| Só aceita token emitido para este servidor; `iss` na resposta | testado |
| `Origin` conferido no `/mcp` | testado |
| Sem repasse de token; só leitura no Zernio | testado |
| Consentimento por app, com destino e permissões | feito |
| Limite de 100 leituras por hora (Zernio: 120) | testado |
| Cookies `__Host-`, `state` de uso único, sem iframe | feito |
| Publicado só em https no próprio endereço; limite por IP no login | testado com simulação |
| Logs sem URL das chamadas (teria `code` e `state`) | configurado, conferir no painel após publicar |

## Chave de cifragem

`TOKEN_KEY` fica em `.dev.vars` (local) e em `wrangler secret` (produção). Cada token cifrado leva o
identificador da chave. Para trocar: `TOKEN_KEY_PREVIOUS` = antiga, `TOKEN_KEY` = nova; cada token é
recifrado na primeira leitura; depois remova a antiga. Perder a chave só obriga a reconectar o Zernio.

## Dependências e CI

Versões exatas, `package-lock.json`, `npm ci`, `npm audit` e varredura de segredos (gitleaks) no CI.

## Etapas

| Etapa | Entrega | Pronta quando |
| --- | --- | --- |
| 1. Base segura | feita | testes passam |
| 2. Zernio | código feito | login real funciona |
| 3 e 4. Ferramentas | código feito | números batem com o painel do Zernio |
| 5. Programas no computador | parcial | Claude Code e Codex validados com dados reais; falta testar no Antigravity |
| 6. Publicar | feita | publicado em `https://social-insight.SEU-SUBDOMINIO.workers.dev` (2026-12-22) |

## Antes de publicar (etapa 6)

1. Cloudflare: conferir a conta (`npx wrangler whoami`; o `account_id` já está fixo) e, no painel,
   em Manage Account → Members, que só o dono tem acesso.
2. `npm run deploy -- <subdominio>` gera os segredos, passa a `PUBLIC_URL` e cria o KV (ver `como-rodar.md`). O cadastro no Zernio é automático por endereço: produção cria o seu. Membros da conta conferidos em 2026-12-22: só o dono.
3. `npm run check` e `npm audit` limpos; commit marcado antes do deploy.
4. Voltar atrás: `npx wrangler rollback --env production`. Cortar acesso: desconectar na página de conexões e trocar os segredos.

## Outras pessoas

Cada pessoa usa a própria conta do Zernio, com o LinkedIn conectado nela; não precisa de GitHub.
Antes de abrir: autorização por escrito do Zernio, trocar a lista de um id por uma regra de acesso e
reavaliar o limite de leituras.
