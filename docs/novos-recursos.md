# Novos recursos (etapas 1 a 8)

Aprovado pelo dono em 2026-12-23. **No ar desde 2026-12-23** (`ESTADO.md`); o código não está no GitHub. Depois o dono pediu "não deixar nada de fora", sempre opcional.
Contrato: `https://zernio.com/openapi-v2.json`, lido em 2026-12-23. Tudo usa `posts:read posts:write`, já pedidos.

| Etapa | Ferramenta | Zernio v2 | Aprovação |
| --- | --- | --- | --- |
| 1 | `listar_agendados` (mostra falhas), `tentar_de_novo` | `POST /posts/{id}/retries` | formulário ou chat |
| 2 | (interno) conferir arquivo e dica no erro | `POST /media/validations` | não publica |
| 3 | `link_de_envio`, só reserva: o padrão é o arquivo anexado no chat (`enviar_midia`) | `POST` e `GET /media/upload-links` | não publica |
| 4 | `preparar_post`: `repostar`, `sem_previa_de_link` | `platformOptions.reshareUrl`, `disableLinkPreview` | a do post |
| 5 | `editar_post`, `apagar_post` | `POST /posts/{id}/edits` e `/platform-deletions`, `GET /jobs/{id}` | formulário ou chat, um post por vez |
| 6 | `importar_post` | `POST /accounts/{id}/external-posts/syncs` | pedido do dono |
| 7 | `quando_postar` | `GET /metrics/posts?groupBy=…` | só leitura |
| 8 | `preparar_post`: `enquete` | `platformOptions.poll` | a do post |
| extra | vídeo com `capa`; Word e PowerPoint; limites de mídia | `mediaItems.thumbnail`, `POST /media/validations` | a do post |
| extra | `preparar_post`: `publico` e `paises_visiveis` (só Page) | `platformOptions.audience`, `geoRestriction` | a do post, com quem vê na prévia |
| extra | `preparar_post`: `destinos` (até 5) | uma entrada em `platforms` por destino | a do post, com a lista na prévia |
| 9 | `listar_comentarios`, `comentar` | `GET`/`POST /comments`, `/comments/{id}/replies`; permissão opcional `messaging` | formulário ou chat, um por vez |

A busca de ids de público (setor, função etc.) exige permissão de anúncios no Zernio: não pedimos; a pessoa informa os ids.

## Critério de pronto

`npm run check` e `quality-gate` passam, com o Zernio simulado recusando o que está fora do contrato.
