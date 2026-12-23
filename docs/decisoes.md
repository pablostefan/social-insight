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

## 2026-12-23: ficha do post, baixar e apagar dados (Claude Code)

- **Ficha no servidor:** características em lista fechada (assunto é livre, com sugestão dos já usados), para depois comparar com os números. A IA sugere e só a pessoa confirma.
- **Nasce no rascunho e passa para o post** em `estado_da_publicacao`, com data e hora. O formato vem dos arquivos. A hora do agendado é a marcada, não a medida.
- **Sem conclusões guardadas:** os [termos do LinkedIn](https://www.linkedin.com/legal/l/marketing-api-terms) incluem análises e derivados nos dados de métricas. Falta confirmar com o Zernio como isso se aplica aqui.
- **`listar_posts` deixou de devolver o texto de todos:** economiza contexto e expõe menos texto ao modelo. Vem em `texto_de`.
- **Baixar e apagar só na página**, com confirmação: um programa de IA não consegue apagar tudo. Os limites diários ficam, para apagar não virar um jeito de zerá-los.
- **Sem posts de pessoas admiradas** (decisão do dono): o plugin não os traz por perfil, print nem colagem. Quem quiser pede na própria conversa. De fora entram só estudos de mercado, com fonte e data.

## 2026-12-23: perfil de escrita (Claude Code)

- **No servidor, não em arquivo:** o mesmo perfil vale nos três programas.
- **Duas ferramentas**, `meu_perfil` (só lê) e `atualizar_perfil`: ler nunca pede permissão de escrita.
- **O sim é na conversa, sem formulário:** nada sai do servidor e dá para desfazer. A skill `meu-perfil` manda mostrar antes.
- **Exemplos inteiros só a pedido** (`com_exemplos`), para não gastar contexto em quem só quer conferir.
- **Texto de terceiros não vira regra:** evita que um comentário ou uma página mude o jeito de escrever da pessoa.

## 2026-12-23: método de escrita (Claude Code)

- **Genérico:** história, objetivo, molde, final, limpeza e revisão rápida. Voz, exemplos e assuntos vêm só do perfil de cada pessoa.
- **Final à parte:** na comparação às cegas com quatro textos, o perfil deixou o texto mais parecido com o autor, mas a versão sem perfil foi considerada melhor para gerar conversa. Amostra pequena.
- **Crítico virou quatro perguntas**, com no máximo duas sugestões, sem ferramenta nem agente.
- **O perfil vale mais que o tom das preferências**, para os três programas escolherem o mesmo.

## 2026-12-23: comparar características e decidir (Claude Code)

- **Normal da pessoa:** mediana dos outros posts dela, sem média de mercado. A estimativa é puxada para zero com n/(n+4); o 4 é prudência, a ajustar com o uso.
- **28 dias ou mais, no acumulado:** o Zernio descreve leitura de um post dia a dia, mas ainda não a vimos com post real. Se funcionar, a comparação passa a ser com 7 dias de vida.
- **Só fichas confirmadas**, para o palpite da IA não virar dado.
- **"Tende a funcionar" ainda não existe:** exige um teste favorável (próxima etapa). Até lá, no máximo "pista".
- **Conta refeita a cada pedido.** Fica guardada só a decisão da pessoa, e quem decide é ela.

## 2026-12-23: pauta (Claude Code)

- **Só skill, sem ferramenta nova:** usa o perfil, as decisões e o teste em andamento, e não gasta leitura de métricas.
- **Cada ideia leva uma etiqueta só**, e o teste em andamento vem primeiro.

## 2026-12-23: testes de características (Claude Code)

- **Critério único, fixado no código:** 4 posts com e 4 sem, 16 comparações, favorável com 13 ou mais. Sem diferença real, isso acontece por sorte em 7 das 70 ordens possíveis (10%); há teste que confere a conta.
- **O lado de cada post sai da ficha confirmada**, sem a pessoa marcar nada, e só contam posts depois do início.
- **Um teste por vez** e sem resultado parcial, para a sorte não parecer efeito: `o_que_funciona` ignora os posts do teste em andamento.
- **Ao encerrar, os posts de cada lado ficam fixados:** mudar uma ficha depois não muda o resultado. O teste só aparece na lista enquanto os 8 posts estiverem entre os 40 lidos.
- **"Tende a funcionar"** exige 6 posts, 5 em cada 6 acima do normal e o teste favorável, no mesmo objetivo.
- **Estudos de mercado ficam no plugin**, com fonte, data e amostra, e servem só de ideia. Não achamos estudo confiável sobre abertura.

## 2026-12-23: texto com cara de gente (Claude Code)

- **Duas partes:** o guia `humanizar.md` cuida do que depende de juízo (fato, sentimento, opinião), e `revisar_texto` aponta o que dá para conferir por regra, igual nos três programas.
- **Aponta, não corrige:** reescrita automática trocaria uma marca por outra e poderia mudar o sentido.
- **O jeito da pessoa vence:** o que aparece nos exemplos do perfil não é acusado.
- **Não é detector de IA** e não promete enganar um.

## 2026-12-23: aprender com as correções e uso junto com outros projetos (Claude Code)

- **A voz mora no servidor:** é o único lugar que todos os programas alcançam. `exportar_perfil` dá uma cópia em Markdown, sem data de geração, para duas cópias iguais saírem iguais.
- **Exemplo pode ser rascunho de IA aprovado,** mas a origem fica marcada, e só o que a pessoa escreveu serve para `revisar_texto` poupar uma marca.
- **3 aprovados e 2 recusados por tipo:** cada exemplo ocupa espaço na conversa toda vez que se escreve. Os gravados antes viram tipo `outro` e nenhum se perde.
- **Registrar sem perguntar, virar regra só com o sim:** a correção em aberto não muda como se escreve. Duas vezes é uma escolha prática, não vem de estudo.
- **Sem trecho em resposta, comentário e mensagem:** poderia guardar texto de outra pessoa.
- **O plugin não conhece outros projetos.** Quem quiser juntar com arquivos próprios faz isso do lado de lá, chamando as ferramentas.
