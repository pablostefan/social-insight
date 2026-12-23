# Estado do projeto

Atualizado em 2026-12-23. `npm run check`: 220 testes passando.

## Feito

- Etapa 1, base segura: pastas novas, Reportei removido, `Origin` conferido, troca de chave de cifragem, CI em `.github/workflows/ci.yml`.
- Login único pelo Zernio, sem GitHub (PKCE, renovação, desconexão). **Login real
  funcionando no Safari** (2026-12-22), com o id do dono em `ALLOWED_ZERNIO_USER_ID`.
- Ferramentas: `conexoes`, `resumo_do_periodo`, `serie_diaria`, `salvar_post`, `listar_posts`, `remover_post`,
  `desempenho_post`, `comparar_posts`, com limite de 100 leituras por hora.
- Servidor local: 401 sem token, 403 com `Origin` de fora.

## Não testado

- Antigravity ligado a este servidor.

## Programas ligados (2026-12-22)

- Codex: login no publicado sem `dcr` (CIMD funciona em produção) e resumo testado, com os mesmos números.
- Claude Code: autenticado no publicado e leituras testadas.
- Antigravity: não testado.

## Publicado (2026-12-22)

No ar na Cloudflare. Sem login, `/mcp` responde `401` e `/conexoes` redireciona para o Zernio.
Leituras testadas com dados reais pelo Claude Code e pelo Codex; o Zernio simulado recusa o que está fora do contrato.
Falta: consumo de CPU (grátis: 10 ms) e conferir os logs no painel.

## Link curto `lnkd.in` (2026-12-22, publicado, versão anterior)

`salvar_post`, `desempenho_post`, `comparar_posts` e `remover_post` aceitam `lnkd.in`: o servidor lê só o
`Location`. Testado com simulação e no endereço publicado (salvar pelo link curto, listar e remover).
O Zernio não aceita `lnkd.in` na leitura de métricas, só URN share ou ugcPost.

## Cliques nulos e CI (2026-12-22 — Antigravity)

- `normalizePostMetrics` (`src/domain/posts.ts`) converte `clicks: 0` em `null` e preserva valores positivos.
- Aplicada em `desempenho_post`, `comparar_posts` (`src/tools/posts.ts`) e `resumo_do_periodo` (`src/tools/period.ts`); nota `CLICKS_NOTE` (`src/tools/shared.ts`) atualizada.
- Testes adicionados em `test/domain.test.ts` e `test/flow.test.ts` (`npm run check`: 41 testes passando).
- Workflow `.github/workflows/ci.yml` criado.

## Protótipo do plugin — P1 (2026-12-22 — Antigravity)

Estrutura criada em `plugin/` (sem segredos, apontando para o endereço publicado):

- Claude Code: `plugin/.claude-plugin/plugin.json` e `plugin/.mcp.json`.
- Codex: `plugin/.codex-plugin/plugin.json` e `plugin/mcp.json`.
- Antigravity: `plugin/.antigravity-plugin/plugin.json` e `plugin/mcp_config.json`.
- Skill compartilhada: `plugin/skills/revisao-semanal/SKILL.md`.
- Guia de validação: `plugin/README.md`.

### Decisões em aberto

Decisões adiadas pelo dono em 2026-12-23 para definir com o tempo:

1. Funcionalidades extras além de revisão semanal e publicação de texto na hora (ex.: ideias, agendar, comentar, outras redes, imagem/PDF).
2. Configurações de preferência no servidor (ex.: fuso horário além de UTC, idioma, tom de escrita, visibilidade padrão).
3. Se Codex ou Antigravity não mostrarem o formulário de elicitation, publicar só pelo Claude no começo.
4. Se o plugin e o repositório serão públicos ao abrir para outras pessoas.

## Preferências no servidor — P2 (2026-12-23 — Antigravity)

- Regras puras em `src/domain/preferences.ts` (`fuso` IANA, `idioma` BCP 47 curto e `tomDeEscrita` até 200 chars; padrão `{ fuso: "UTC", idioma: "pt-BR", tomDeEscrita: null }`).
- Persistência por usuário no Durable Object `Connections` (`getPreferences` e `updatePreferences` em `src/connections.ts`).
- Ferramenta MCP `preferencias` (`src/tools/preferences.ts`, registrada em `src/tools/index.ts`) para ler e alterar o registro.
- Formulário em `/conexoes` e rota `POST /conexoes/preferencias` com proteção CSRF (`src/auth/web.ts`), sincronizados com a ferramenta MCP.
- Testes em `test/domain.test.ts` e `test/flow.test.ts` (`npm run check`: 46 testes passando).

## Elicitation, rascunhos e publicação — P3, P4 e P5 (2026-12-23 — Antigravity)

- Regras puras em `src/domain/drafts.ts`: limite de 3.000 chars, prévia com `⏎` até 4.000 chars, TTL de 7 dias, limite de 3 publicações/dia, `approvalHash` SHA-256 e `validateMentionUrl`.
- Autorização incremental no Zernio (`src/zernio/oauth.ts`, `src/auth/zernio.ts`, `src/connections.ts`, `src/auth/web.ts`): leitura padrão preservada; botões **Ativar/Desativar publicação** em `/conexoes` (`posts:read posts:write`) com proteção CSRF e registro DCR separado por escopo.
- Escrita na API v2 (`src/zernio/api.ts`): `createPost` (`POST /v2/posts` com `Idempotency-Key`) e `postJobStatus` (`GET /v2/posts/jobs/:id`).
- Ferramentas MCP (`src/tools/publishing.ts` e `src/tools/index.ts`, total de 13 ferramentas): `ensaio_formulario`, `preparar_post`, `publicar_post` (elicitation + `requestState` assinado + uso único + máquina de estados `pendente → enviando → publicado / incerto`) e `estado_da_publicacao`.
- `conexoes` agora também informa `"publicacao": "ativa" | "desativada"`.
- Ajustes `[avaliar]` da P2 resolvidos: limites exportados de `src/domain/preferences.ts` e validação antes da chamada RPC em `src/tools/preferences.ts` e `src/auth/web.ts`.

## Correção da publicação (2026-12-23 — Claude Code)

- A publicação da P5 não seguia o contrato v2 do Zernio; foi refeita pela documentação (`docs/publicacao.md`), com marcações, primeiro comentário, validação e nome da conta no formulário.
- Zernio simulado estrito em `test/fake-zernio-publish.ts`; `npm run check`: 72 testes passando; `npm audit`: 0 falhas.
- **A publicação nunca foi testada no Zernio real.**

## Deploy (2026-12-23)

Publicação no ar. Voltar atrás: `npx wrangler rollback --config wrangler.local.jsonc --env production`.
Conferido sem login: `/mcp` responde 401 e `/conexoes` pede ao Zernio só leitura.

## Agendamento, arquivos, plugin e visual (2026-12-23 — Claude Code)

- Páginas do servidor com visual próprio e acentos: **no ar** desde 2026-12-23.
- Ferramentas novas: `enviar_midia`, `listar_agendados`, `alterar_agendamento`, `cancelar_agendamento`; `preparar_post` aceita arquivos e horário (17 ferramentas).
- Plugin montado por `npm run plugin`, com as skills `revisao-semanal` e `escrever-post`.
- `npm run check`: 94 testes. Só com Zernio simulado; sem push.
- **Agendamento e arquivos no ar** em 2026-12-23 para o primeiro teste real (um post agendado feito pelo dono).

## Aprovação pelo chat e Page (2026-12-23 — Claude Code)

- Teste real: um post agendado com aprovação escrita (liberação avulsa, já removida) e cancelado antes de sair.
- O formulário não aparece em sessão do Claude iniciada por projeto (controle remoto).
- **No ar** com o "sim" do dono: `aprovacao_no_chat` / `sem_formulario` (ligados por `aprovacaoNoChat` em `deploy.local.json`) e `preparar_post` com `pagina`.
- Não testado num post real: Page (`organizationUrn`) e marcação de pessoa por Page.

## Novos recursos, etapas 1 a 8 (2026-12-23 — Claude Code)

`docs/novos-recursos.md`: 6 ferramentas novas (23 no total; `link_de_envio` é só reserva), enquete, repost e conferência de arquivo. Só com Zernio simulado.

## Mídia: capa, Word/PowerPoint e limites (2026-12-23)

Depois das etapas 1 a 8. Depois vieram público e países (Page), vários destinos e comentários (permissão opcional): 25 ferramentas. Cópia do estado anterior: `_to_delete/2026-12-23/etapas-1-8.tar.gz`.

## Deploy dos recursos novos (2026-12-23)

**No ar**, commit local `afb4b33`, sem push. Versão `af9a2474-6886-4aed-80f3-d5c2d3b4efb6`; a anterior é `f75a9c0c-275b-4647-8dcf-c8d6eb51ae07`.
Post de teste na Page publicado pela aprovação no chat. Nada dos recursos novos foi testado no Zernio real.

## Correções da auditoria (2026-12-23)

Commit local, sem push; deploy aguardando o dono. Motivo da falha, Page e texto antigo na prévia, chave do comentário, destino padrão, aviso de várias contas, limites diários, revogar programas, textos e documentação. `npm run check`: 128 testes.
Testes reais na Page: publicar, editar e apagar funcionaram (confirmado pelo dono).
Programa com formulário precisa usá-lo: o chat só vale se o formulário voltar cancelado em menos de 2 s (aproximação, `docs/publicacao.md`).

## Tela de permissões (2026-12-23)

Nova `/conexoes` (dois painéis por linha, uma autorização só), branch `claude/tela-conexoes`, só local, sem deploy. Não testada com o Zernio real.

## Page, interações e resposta automática (2026-12-23)

Branch `claude/linkedin-page-interacoes`, só local, só Zernio simulado. `docs/pagina-e-interacoes.md`.

## Níveis "Ler", fuso e tela fiel ao desenho (2026-12-23)

Branch `claude/project-thread-w9ajts`: junta correções da auditoria, Page/interações e a tela nova. Só Zernio simulado.
Imagens em `_telas/conexoes-v2-*.png` (fora do git). `docs/publicacao.md`, "Níveis de acesso".

## Deploy dos níveis, tela nova, Page e interações (2026-12-23)

**No ar** com o "sim" do dono, versão `c355d056-91b7-477d-b585-a56d8f1fd5c1`, sem push. Voltar:
`npx wrangler rollback af9a2474-6886-4aed-80f3-d5c2d3b4efb6 --config wrangler.local.jsonc --env production`.
Depois: `/mcp` 401 sem login, ferramenta `conexoes` ok; `/conexoes` deu 500 em 6 dos primeiros pedidos e depois
só 302 (causa não confirmada). A tela logada não foi aberta no endereço publicado.

## Documentação de funcionalidades e limites (2026-12-23)

`plugin/skills/escrever-post/references/funcionalidades.md` é a referência única (vai junto no plugin). Commit local, sem push.
Imagens, marcação e primeiro comentário como "provado na Page" vêm do relato na conversa do projeto, sem
registro anterior neste arquivo.

## Ficha do post e dados da pessoa (2026-12-23)

Branch `claude/ficha-do-post`, só local, só Zernio simulado, sem deploy. `classificar_post` (37 ferramentas), `ficha` em
`preparar_post`, `texto_de` em `listar_posts`, baixar e apagar dados em `/conexoes`. `npm run check`: 161 testes.
Leitura no Zernio real (só leitura): o catálogo lista, por post e por dia, `follows`, `profileViews` e `sends`; não visto com post
real, porque os 21 posts da conta voltam `post_not_found` e os publicados fora ainda não foram importados.
Próxima etapa: prova com perfil fictício nos três programas, depois do deploy.

## Perfil de escrita (2026-12-23)

Mesma branch, mesmas condições. `meu_perfil` e `atualizar_perfil` (39 ferramentas) e a skill `meu-perfil`; `escrever-post` lê o
perfil antes de escrever. `npm run check`: 166 testes. Falta ver o mesmo perfil em dois programas de verdade, o que depende de deploy.

## Método de escrita (2026-12-23)

`plugin/skills/escrever-post/references/metodo.md`; plugin 0.5.0. Só texto de skill: falta a pessoa aprovar um rascunho feito com ele.

## Comparação e decisões (2026-12-23)

`o_que_funciona` e `decidir_caracteristica` (41 ferramentas); a lista está na skill `revisao-semanal`. `npm run check`: 174 testes, só
simulado. A resposta real do Zernio para um post que ele não conhece, nesta leitura, ainda não foi vista. Tudo sem commit.

## Testes de características (2026-12-23)

`iniciar_teste`, `acompanhar_teste` e `encerrar_teste` (44 ferramentas); `references/testes.md` e `references/estudos.md` na skill
`revisao-semanal`. `npm run check`: 183 testes. Fora do conjunto pedido para deploy (etapas 1 a 4).
Skill `pauta` (só texto, usa as ferramentas que já existem), também fora desse conjunto.

## Texto com cara de gente, prova e auditoria (2026-12-23)

`revisar_texto` (45 ferramentas) e `references/humanizar.md`; `preparar_post` devolve `marcasDeIa`.
**No ar** com o "sim" do dono, commit local `ef93991`, sem push, versão `7f0b1e82-34d4-44de-8010-62a03c6f22ad`. Voltar:
`npx wrangler rollback c355d056-91b7-477d-b585-a56d8f1fd5c1 --config wrangler.local.jsonc --env production`.
Conferido sem login: `/mcp` 401, `/conexoes` 302, `Origin` de fora 403. Com a conta real, nada foi usado ainda: no Codex as
ferramentas não apareceram (falta ver o login). `POST` sem corpo em `/conexoes/*` responde 500 em vez de 400 (já era assim).
Prova com uma pessoa fictícia e Zernio simulado: no Claude Code, perfil, lista, início de teste, pauta e rascunho; no Codex, rascunho.
No Antigravity só a lista de ferramentas: sem tela, ele recusa ferramentas que pedem permissão.
Comparação às cegas de 4 pares de textos (3 histórias), 2 juízes de IA, 2 ordens: "menos IA" 14 de 16 para o plugin, "mais dela" 13 de
16, "mais conversa" 13 de 16. Amostra pequena e juízes de IA: não prova resultado no LinkedIn. A pergunta final foi a parte mais
criticada, e o método passou a tratá-la como opcional; essa mudança não foi comparada de novo.
Limite conhecido: o Codex ainda acrescentou frases que a pessoa não contou; a skill manda cortar ou avisar ("Acrescentei: ...").
Auditoria de código e de skills: achados corrigidos. O principal era uma expressão em `ai-signs.ts` que travava com hashtags coladas.

## Aprender com as correções (2026-12-23)

Branch `claude/voz-e-aprendizado`, só local, sem push. Exemplos por tipo, `exportar_perfil`, `registrar_correcao`,
`minhas_correcoes` e `resolver_correcao` (49 ferramentas); `publicar_post` e as outras ações dizem `aprovadoPor`; guia
`references/responder.md`; plugin 0.6.0. As skills desta versão precisam do servidor novo: até o deploy, o que está no ar não tem
as quatro ferramentas.

## Próximo passo

Com o sim do dono: commit e deploy desta branch. Só depois, instalar o plugin 0.6.0 nos três programas (`plugin/README.md`) e entrar com a conta. Depois, os testes reais abaixo.

Testes reais que faltam (tabela "Provado" na referência).

## Comandos

- `npm install` (Node 22 ou mais novo)
- `npm run dev` (http://localhost:8788)
- `npm run check`
