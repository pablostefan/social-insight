# Social Insight

Um servidor MCP para ver o desempenho do **seu** LinkedIn pessoal, e publicar nele, conversando com um assistente de IA.

MCP (Model Context Protocol) é o padrão que deixa programas como Claude, Codex e Antigravity usarem ferramentas externas. Este servidor roda na sua conta da Cloudflare e fala com o LinkedIn através do [Zernio](https://zernio.com), usando a sua conta lá.

## O que faz

- **Métricas:** resumo de um período, série diária, seguidores e desempenho de posts. Os números são lidos na hora; o servidor não guarda métricas.
- **Publicação (opcional):** texto, com marcações e primeiro comentário, mais imagens, um PDF ou um vídeo. Só funciona depois que você ativa, e cada post pede a sua aprovação num formulário (quem roda o próprio servidor pode ligar a [aprovação pelo chat](docs/publicacao.md), menos segura, que vem desligada).
- **Também:** Word e PowerPoint, capa de vídeo, enquete, repost, Page (com público e países), vários destinos, tentar de novo, editar e apagar (com limite diário), importar post antigo, `quando_postar` e, com permissão opcional, comentários, curtidas e resposta automática. Para Page: métricas, público e reações ([detalhes](docs/pagina-e-interacoes.md)).
- **Agendamento:** publica no horário que você marcar, no fuso escolhido em `/conexoes`; alterar e cancelar também pedem aprovação.
- **Plugin:** instala o servidor e quatro skills no Claude Code, no Codex ou no Antigravity ([como](plugin/README.md)).

[Funcionalidades, permissões e limites](plugin/skills/escrever-post/references/funcionalidades.md): as 49 ferramentas, uma a uma.

## O que já foi testado

| Parte | Situação |
| --- | --- |
| Métricas do período | testadas com dados reais no Claude Code e no Codex |
| Métricas por post, perfil, comparação e testes de características | só com um Zernio simulado (o perfil já foi gravado e lido na conta real); perfil e escrita usados no Claude Code e no Codex com uma pessoa fictícia |
| Publicação em Page | texto, imagens, marcação, primeiro comentário, editar e apagar |
| Agendamento | um post agendado e cancelado antes de sair |
| Publicação no perfil pessoal | publicar na hora, só com um Zernio simulado |
| Antigravity | lista as ferramentas e as skills; não testado numa conversa inteira |
| Documento, vídeo, enquete, repost, público, comentários e métricas de Page | só com um Zernio simulado; vídeo grande pode estourar o limite de processamento do plano grátis |
| Plugin | instala no Claude Code e no Codex (configuração de teste); não usado numa conversa |

O Zernio pode cobrar pelo uso; confira os preços e os termos dele antes. O servidor aceita **uma pessoa só**: cada um publica o seu.

## O que você precisa

- Node 22 ou mais novo.
- Conta no Zernio com o seu LinkedIn conectado.
- Conta na Cloudflare (o plano grátis tem sido suficiente para uso pessoal).

## Rodar no seu computador

```bash
npm install
```

```bash
cp .dev.vars.example .dev.vars
```

Preencha as duas chaves do `.dev.vars` (cada uma com `openssl rand -base64 32`), depois:

```bash
npm run dev
```

Abra http://localhost:8788/conexoes e entre com o Zernio. Na primeira vez aparece "Acesso negado" com o seu id: ponha-o em `allowedZernioUserId`, no `deploy.local.json` (copie de `deploy.local.example.json`), e reinicie.

## Publicar na Cloudflare

1. `npx wrangler login`
2. Em `deploy.local.json`, preencha `accountId` e `subdomain` (painel da Cloudflare, em Workers & Pages).
3. `npm run deploy`

O `deploy.local.json` fica fora do git. O script roda os testes, gera as chaves de produção se faltarem e publica. Detalhes, riscos do endereço público e como voltar atrás: [`docs/como-rodar.md`](docs/como-rodar.md).

## Ligar o seu programa

O endereço é `https://social-insight.SEU-SUBDOMINIO.workers.dev/mcp`. No Claude Code:

```bash
claude mcp add --transport http social-insight https://social-insight.SEU-SUBDOMINIO.workers.dev/mcp
```

Para Codex, Antigravity e o plugin, copie o arquivo `.example` correspondente (sem o `.example` no nome) e troque o endereço.

## Segurança

- O login padrão pede ao Zernio só leitura. A permissão de publicar é separada e pode ser desativada em `/conexoes`.
- A aprovação do post depende de o programa mostrar o formulário de verdade: ligue só programas em que você confia.
- Tokens guardados cifrados. Segredos nunca vão para o git.

## Documentos

[Como rodar](docs/como-rodar.md) · [Decisões](docs/decisoes.md) · [Publicação](docs/publicacao.md) · [Marcações](docs/mencoes.md) · [Page e interações](docs/pagina-e-interacoes.md) · [Histórico](docs/historico) · [Estado](ESTADO.md) · [Regras para assistentes](AGENTS.md)

```bash
npm run check
```

## Licença

[MIT](LICENSE).
