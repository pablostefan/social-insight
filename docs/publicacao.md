# Publicação de posts

Só texto no perfil pessoal, publicado na hora. Contrato lido em docs.zernio.com (API v2) em 2026-12-23; **nada confirmado num post real**.

## Fluxo

1. `/conexoes` → **Ativar publicação** (uma vez).
2. `preparar_post`: resolve marcações, confere no Zernio (`POST /v2/posts/validations`) e grava o rascunho (7 dias).
3. `publicar_post`: mostra o formulário com conta, texto, primeiro comentário e avisos; só "Publicar" envia `POST /v2/posts`.
4. `estado_da_publicacao`: lê `GET /v2/posts/{id}` e devolve estado e link.

Estados: `pendente → enviando → publicado / falhou`; `incerto` quando o envio ficou sem resposta.

Marcação: escreva `@[link do perfil ou da empresa]`. Nome e formato vêm de `GET /v2/accounts/{id}/profile-lookups`; nome deduzido é recusado (`docs/mencoes.md`).

Limites: 3.000 caracteres no post, 1.250 no comentário, 4.000 no formulário, 3 publicações por dia.

## Só um post real confirma

- O Zernio aceita o registro com `posts:read posts:write` e libera validar, publicar e ler o post.
- `platformPostId` ou `platformPostUrl` trazem um URN `share`/`ugcPost` (sem isso o post não é salvo para métricas).
- O formato de `mentionFormat` e se a marcação fica clicável. Marcar **pessoa** pode exigir que a conta administre uma página de empresa.
- Se o Zernio escapa os caracteres reservados.
- Se o primeiro comentário sai, e se uma falha só nele aparece em algum lugar (hoje não lemos isso).

## Testar (depende do dono)

1. Em https://social-insight.SEU-SUBDOMINIO.workers.dev/conexoes, **Ativar publicação**.
2. No Claude Code do terminal: "prepare um post com o texto …" e depois "publique o rascunho". Leia o formulário e aprove um post que você queira no ar.
3. "Qual o estado da publicação?" e abra o link.
4. Desativar em `/conexoes` se não for usar, e conferir os apps conectados no Zernio.

O formulário depende de o programa mostrá-lo de verdade: um programa mal-intencionado poderia responder por você.
