# Publicação de posts

Perfil pessoal: texto, com imagens, PDF ou vídeo, na hora ou agendado. Contrato lido em docs.zernio.com (API v2) em 2026-12-23; **nada confirmado num post real**.

## Fluxo

1. `/conexoes` → **Ativar publicação** (uma vez).
2. `preparar_post`: resolve marcações, confere no Zernio (`POST /v2/posts/validations`) e grava o rascunho (7 dias).
3. `publicar_post`: mostra o formulário com conta, texto, primeiro comentário e avisos; só "Publicar" envia `POST /v2/posts`.
4. `estado_da_publicacao`: lê `GET /v2/posts/{id}` e devolve estado e link.

Estados: `pendente → enviando → publicado / falhou`; `incerto` quando o envio ficou sem resposta.

Marcação: escreva `@[link do perfil ou da empresa]`. Nome e formato vêm de `GET /v2/accounts/{id}/profile-lookups`; nome deduzido é recusado (`docs/mencoes.md`).

Limites: 3.000 caracteres no post, 1.250 no comentário, 4.000 no formulário, 3 publicações por dia (contadas no dia UTC em que o post sai).

## Arquivos

| Tipo | Quantidade | Limite por arquivo (nosso) |
| --- | --- | --- |
| JPEG, PNG, GIF | até 20 | 8 MB |
| PDF | 1 | 20 MB |
| MP4, MOV, AVI | 1 | 100 MB |

Sem misturar tipos. Não conferimos duração do vídeo (10 min no perfil pessoal) nem páginas do PDF (300).

1. `enviar_midia` com `url` (https público; o servidor copia) ou com `nome`, `tipo` e `tamanho` (devolve um endereço temporário para o `PUT`, via `POST /v2/media/uploads`).
2. `preparar_post` com `midia: [{id, descricao}]`: o servidor confirma o envio, lê o arquivo, confere tipo pelo conteúdo e tamanho e guarda o hash.
3. O formulário mostra nome, tipo, tamanho, começo do hash e, se couber, o link. Antes de enviar, o servidor lê de novo e recusa se o arquivo mudou.

Quem tiver o endereço temporário pode trocar o arquivo enquanto ele valer. A conferência é feita logo antes do envio, não no momento em que o Zernio copia: **confirmar no Zernio real quando a cópia acontece**.

## Agendar, alterar e cancelar

- `preparar_post` com `agendar_para` (`AAAA-MM-DDTHH:MM`, horário de Brasília) e depois `publicar_post`. Mínimo de 5 minutos no futuro, conferido de novo depois da resposta.
- `listar_agendados`; `alterar_agendamento` (`PATCH /v2/posts/{id}`) e `cancelar_agendamento` (`DELETE`), cada um com formulário. Faltando menos de 2 minutos, recusam.
- Alteração sem resposta: o servidor guarda o horário mais tarde e mantém as duas vagas do dia.
- **Desativar a publicação não cancela os agendados**: eles seguem na fila do Zernio. A tela avisa.

## Aprovação pelo chat (desligada por padrão)

Para quando o programa não mostra o formulário. Liga só com `"aprovacaoNoChat": true` em `deploy.local.json`.

1. `publicar_post` ou `alterar_agendamento` com `aprovacao_no_chat: "pedir"` devolve a prévia e um código.
2. O dono responde "sim" por escrito; a mesma chamada é repetida com o código. Vale uma vez, por 30 minutos, só para aquele conteúdo.
3. `cancelar_agendamento` com `sem_formulario: true` cancela direto.

**Risco:** o servidor não vê quem devolveu o código. Ele confia no assistente, que pode errar ou ser enganado por um texto (prompt injection). O formulário é a opção mais segura.

## Post em uma Page

`preparar_post` com `pagina` (número da Page que a conta administra). O post não entra na lista de métricas. **Não testado:** se o Zernio aceita `organizationUrn` na v2 e se uma Page consegue marcar pessoas.

## Só um post real confirma

- O Zernio aceita o registro com `posts:read posts:write` e libera validar, publicar e ler o post.
- `platformPostId` ou `platformPostUrl` trazem um URN `share`/`ugcPost` (sem isso o post não é salvo para métricas).
- O formato de `mentionFormat` e se a marcação fica clicável. Marcar **pessoa** pode exigir que a conta administre uma página de empresa.
- Se o Zernio escapa os caracteres reservados.
- Se o primeiro comentário sai, e se uma falha só nele aparece em algum lugar (hoje não lemos isso).
- Se o `PATCH` sem opções apaga o primeiro comentário antigo (`primeiro_comentario: ""`).
- Se o agendado sai na hora, e o que `GET /v2/posts/{id}` devolve enquanto espera.
- Se o envio de arquivos aceita o nosso token, quanto dura o endereço temporário e se PDF e vídeo saem certos.
- Se conferir o hash de um vídeo cabe no limite de CPU do plano grátis da Cloudflare (10 ms).

## Testar (depende do dono)

1. Em https://social-insight.SEU-SUBDOMINIO.workers.dev/conexoes, **Ativar publicação**.
2. No Claude Code do terminal: "prepare um post com o texto …" e depois "publique o rascunho". Leia o formulário e aprove um post que você queira no ar.
3. "Qual o estado da publicação?" e abra o link.
4. Depois do texto, teste um agendado para daqui a 15 minutos (e cancele outro), uma imagem e um PDF.
5. Desativar em `/conexoes` se não for usar, e conferir os apps conectados no Zernio.

O formulário depende de o programa mostrá-lo de verdade: um programa mal-intencionado poderia responder por você.
