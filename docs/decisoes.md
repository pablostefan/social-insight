# Decisões

| Data | Decisão | Motivo |
| --- | --- | --- |
| 2026-12-22 | Consulta ao vivo, sem coleta diária | O dono não quer rotina de coleta; reduz o risco com a regra de 48 h |
| 2026-12-22 | MCP remoto próprio, TypeScript na Cloudflare | Serve os três programas; objetivo de aprender MCP. Vercel foi considerada |
| 2026-12-22 | Só a conta Cloudflare pessoal | Há outra conta visível, de um amigo |
| 2026-12-22 | Login só pelo Zernio, sem GitHub | Quem for usar pode não ter GitHub; uma tela a menos; o `sub` do userinfo identifica a pessoa |
| 2026-12-22 | Só em http://localhost o cookie sai sem `Secure` e sem `__Host-` | O Safari não os guarda fora de HTTPS; publicado, nada muda |
| 2026-12-22 | Só Zernio, sem Reportei | Mesmos totais, traz por post; um login a menos |
| 2026-12-22 | API v2 do Zernio (`api.zernio.com/v2`), sem nada da v1 | A v1 só recebe correções até 07/03/2027 e cobre nada a mais para nós. Falta confirmar com a conta real que o nosso token OAuth vale na v2 |
| 2026-12-22 | API REST do Zernio, não o MCP dele | O servidor é um programa, sem modelo no meio |
| 2026-12-22 | Guardar só URN, data e apelido | Não reenviar links, sem guardar métricas |
| 2026-12-22 | Regras puras em `src/domain/` e nomes de ferramenta estáveis | Pode virar plugin no futuro |
| 2026-12-22 | Publicar pelo Zernio é fase futura, não exclusão | Pedido do dono; hoje os escopos são só de leitura |
| 2026-12-22 | Post salvo aceita texto colado e origem | Preparar a publicação sem trocar o formato depois |

## 2026-12-22: aceitar links `lnkd.in`

O dono pediu. O `lnkd.in` responde 301 e o endereço do post já traz `share-<id>`, então basta ler o
`Location`, sem abrir a página. Risco aceito: os termos do LinkedIn restringem acesso automatizado.

## 2026-12-22: cliques `0` → `null` e CI ativado — Antigravity

- **Decisão:** converter `clicks: 0` em `null` via função pura `normalizePostMetrics` (`src/domain/posts.ts`), aplicada em `desempenho_post`, `comparar_posts` e `resumo_do_periodo`. Valores positivos continuam sendo repassados.
- **Motivo:** a documentação do Zernio indica que cliques só existem em página de empresa; em perfil pessoal a API devolve `0`, e a regra do projeto exige `null` para número ausente.
- **CI:** ativado `.github/workflows/ci.yml` para rodar `npm run check`, `npm audit --audit-level=high` e `gitleaks` em push e pull request. — Antigravity

## 2026-12-22: protótipo do plugin (P1) em `plugin/` — Antigravity

- **Decisão:** criar `plugin/` com os três manifestos em subpastas separadas (`.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `.antigravity-plugin/plugin.json`), três configs MCP (`.mcp.json`, `mcp.json`, `mcp_config.json`) apontando para `https://social-insight.SEU-SUBDOMINIO.workers.dev/mcp` sem segredos, e uma skill compartilhada em `plugin/skills/revisao-semanal/SKILL.md`.
- **Motivo:** separar os manifestos evita colisão de campos entre Claude Code, Codex e Antigravity enquanto compartilha a mesma skill e o mesmo servidor remoto.
- **Débitos registrados:** 4 perguntas em aberto (funcionalidades extras, configurações de preferência, fallback só no Claude se elicitation falhar em Codex/Antigravity, e visibilidade pública do repositório/plugin) ficam como débito para decisão gradual, a pedido do dono. — Antigravity

## 2026-12-23: preferências no servidor (P2) — Antigravity

- **Decisão:** guardar preferências por usuário (`fuso`, `idioma`, `tomDeEscrita`) no Durable Object `Connections`, com validação pura em `src/domain/preferences.ts` (fuso IANA via `Intl.DateTimeFormat`, código de idioma BCP 47 curto e tom até 200 caracteres).
- **Interface:** ferramenta MCP `preferencias` (`src/tools/preferences.ts`) e formulário em `/conexoes` (`POST /conexoes/preferencias` com proteção CSRF em `src/auth/web.ts`), lendo e gravando o mesmo registro para valer igual nos três programas.
- **Padrão inicial:** `{ fuso: "UTC", idioma: "pt-BR", tomDeEscrita: null }`. Campos extras (como visibilidade padrão) ficam como débito até o dono definir. — Antigravity

## 2026-12-23: elicitation, rascunhos e publicação (P3, P4 e P5) — Antigravity

- **Decisão:** implementar P3 (`ensaio_formulario`), P4 (`preparar_post`) e P5 (`publicar_post`, `estado_da_publicacao`) em `src/tools/publishing.ts` usando `@modelcontextprotocol/server` 2.6.0 (`createRequestStateCodec`, `inputRequired`, `inputResponse`, `acceptedContent`).
- **Regras puras:** `src/domain/drafts.ts` centraliza limites (3.000 chars no LinkedIn, 4.000 na prévia do formulário com `⏎`, TTL de 7 dias, limite de 3 publicações/dia, `approvalHash` SHA-256 e `validateMentionUrl` de `docs/mencoes.md`).
- **Autorização incremental:** mantido `ZERNIO_SCOPES` só leitura como padrão; adicionado `ZERNIO_WRITE_SCOPES` (`posts:read posts:write`) ativado só via botão em `/conexoes` (desde a tela nova, `POST /conexoes/permissoes`), com registro DCR separado por escopo em `Connections.register(scope)`.
- **Segurança contra publicação duplicada:** uso único de aprovação (`consumeApproval`), `Idempotency-Key` por rascunho no `POST /v2/posts` e máquina de estados `pendente → enviando → publicado / incerto` (estado `incerto` bloqueia reenvio).
- **Ajustes `[avaliar]` da P2 resolvidos:** limites de preferências exportados de `src/domain/preferences.ts` e validação antecipada com `mergePreferences` antes da chamada RPC ao Durable Object.
- **Pendências registradas:** testes reais, deploy, débitos de produto e P6 registrados à parte. — Antigravity

## 2026-12-23: correção da publicação — Claude Code

- **Resultado lido do post** (`GET /v2/posts/{id}`), não do job: um pedido só, e o post é quem diz o estado e o link.
- **Envio sem resposta certa** reenvia com a mesma `Idempotency-Key` (até 23 h). Recusa certa (4xx, menos 409) devolve o rascunho e a cota.
- **Tokens:** renovar nunca revoga (no Zernio, revogar um refresh token antigo derruba a autorização inteira). Só revoga o anterior quando o login novo é de outro registro (outros escopos).
- **Login:** quem ativou a publicação pede escrita em todo login, até desativar ou desconectar.
- **Caracteres reservados:** avisamos no formulário em vez de barrar, para não travar parênteses e `_`; falta testar num post real.

## 2026-12-23 — Agendamento, arquivos e plugin (Claude Code)

- **Um rascunho, um formulário por ação:** agendar usa `publicar_post`; alterar e cancelar têm ferramentas próprias. A aprovação inclui horário e o hash de cada arquivo.
- **Arquivos pelo envio temporário do Zernio:** o Worker não guarda o arquivo; lê em pedaços para calcular o hash. Limites menores que os do LinkedIn por causa dessa leitura.
- **Plugin gerado, não versionado:** o endereço do servidor é de cada pessoa, então `npm run plugin` monta o pacote em `dist/`.
- **Enquete e repost:** ficaram para depois.

## 2026-12-23 — Aprovação pelo chat (Claude Code)

- **Motivo:** em sessão do Claude iniciada por projeto o formulário não aparece, e o dono pediu para aprovar na própria conversa.
- **Decisão do dono:** `aprovacao_no_chat` e `sem_formulario`, desligados por padrão. Código preso ao conteúdo, uso único, 30 minutos.
- **Risco aceito:** o servidor confia que o assistente só repete o código depois do "sim". Vale em qualquer programa conectado; cancelar não pede aprovação.
- **Alternativa não escolhida por ora:** página de aprovação com passkey, que não depende do assistente.
