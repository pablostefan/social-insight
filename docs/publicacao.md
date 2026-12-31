# Publicação de posts

Perfil pessoal ou Page: texto, com imagens, documento ou vídeo, na hora ou agendado. Contrato lido em docs.zernio.com (API v2) em 2026-12-23. O que já foi provado na conta real, ferramenta por ferramenta, e todos os limites: [Funcionalidades, permissões e limites](../plugin/skills/escrever-post/references/funcionalidades.md).

## Fluxo

1. `/conexoes` → **Publicações: Ler e publicar** → **Salvar e autorizar** (uma vez).
2. `preparar_post`: resolve marcações, confere no Zernio (`POST /v2/posts/validations`) e grava o rascunho (7 dias).
3. `publicar_post`: mostra o formulário (ou a prévia no chat) com conta, texto, primeiro comentário e avisos; só "Publicar" envia `POST /v2/posts`.
4. `estado_da_publicacao`: lê `GET /v2/posts/{id}` e devolve estado e link.

Estados: `pendente → enviando → publicado / falhou`; `incerto` quando o envio ficou sem resposta.

Marcação: escreva `@[link do perfil ou da empresa]`. Nome e formato vêm de `GET /v2/accounts/{id}/profile-lookups`; nome deduzido é recusado (`docs/mencoes.md`).

Limites: 3.000 caracteres no post, 1.250 no comentário, 4.000 no formulário, 3 publicações por dia (contadas no dia UTC em que o post sai).

## Arquivos

| Tipo | Quantidade | Limite por arquivo |
| --- | --- | --- |
| JPEG, PNG, GIF | até 20 | 8 MB; de 552x276 a 8192x8192 |
| PDF, DOC, DOCX, PPT, PPTX | 1 | 100 MB; 300 páginas (não conferidas) |
| MP4, MOV, AVI | 1 | 100 MB (nosso; o LinkedIn vai a 5 GB); 256x144 a 4096x2304, proporção 1:2,4 a 2,4:1 |

Sem misturar tipos. Com mais de 10 arquivos num post, o Zernio não é consultado (limite de chamadas da Cloudflare) e as dimensões viram aviso. Não dá para medir no servidor, e vira aviso na prévia: duração do vídeo (3 s a 10 min no perfil, 30 min na Page), quadros por segundo (10 a 60) e páginas. Word e PowerPoint têm só o contêiner conferido. Vídeo aceita `capa` (id de uma imagem); se o LinkedIn a recusar, sai a automática sem aviso.

1. `enviar_midia` com `url` (https público; o servidor copia) ou com `nome`, `tipo` e `tamanho` (devolve um endereço temporário para o `PUT`, via `POST /v2/media/uploads`).
2. `preparar_post` com `midia: [{id, descricao}]`: o servidor confirma o envio, lê o arquivo, confere tipo pelo conteúdo e tamanho e guarda o hash.
3. O formulário mostra nome, tipo, tamanho, começo do hash e, se couber, o link. Antes de enviar, o servidor lê de novo e recusa se o arquivo mudou.

Quem tiver o endereço temporário pode trocar o arquivo enquanto ele valer. A conferência é feita logo antes do envio, não no momento em que o Zernio copia. Pela documentação, o arquivo é copiado quando o post é criado ou alterado, o endereço de envio vale 1 hora e o arquivo enviado, 7 dias.

`enviar_midia` com `url`: o servidor abre o endereço pedido, então um assistente enganado poderia mandar dados para fora na própria URL. Limite de 10 por dia.

## Agendar, alterar e cancelar

- `preparar_post` com `agendar_para` (`AAAA-MM-DDTHH:MM`, no fuso das preferências, padrão São Paulo) e depois `publicar_post`. Mínimo de 5 minutos no futuro, conferido de novo depois da resposta.
- `listar_agendados`; `alterar_agendamento` (`PATCH /v2/posts/{id}`) e `cancelar_agendamento` (`DELETE`), cada um com formulário. Faltando menos de 2 minutos, recusam.
- Alteração sem resposta: o servidor guarda o horário mais tarde e mantém as duas vagas do dia.
- **Desativar a publicação não cancela os agendados**: eles seguem na fila do Zernio. A tela avisa.

## Aprovação pelo chat (desligada por padrão)

Para quando o programa não mostra o formulário. Liga só com `"aprovacaoNoChat": true` em `deploy.local.json`.

1. `publicar_post` ou `alterar_agendamento` com `aprovacao_no_chat: "pedir"` devolve a prévia e um código.
2. O assistente pergunta com o botão do programa (sem botão, o dono escreve "sim"); só então a chamada é repetida com o código. Vale uma vez, por 30 minutos, só para aquele conteúdo.
3. `cancelar_agendamento` com `sem_formulario: true` cancela sem código.

**Risco:** o servidor não vê quem devolveu o código. Ele confia no assistente, que pode errar ou ser enganado por um texto (prompt injection). O formulário é a opção mais segura. 

**Programa com formulário precisa usá-lo.** Se ele declara formulário, `"pedir"` e `sem_formulario` mostram o formulário primeiro. O chat só é liberado se o formulário voltar cancelado em menos de 2 s, sinal de que o programa o cancelou sozinho (controle remoto). **É uma aproximação:** o protocolo responde `cancel` também quando você cancela, então um Esc muito rápido conta como automático, e um programa lento para cancelar perde o botão. Sem `"pedir"`, esse mesmo cancelamento não libera nada: a resposta só ensina o caminho pelo chat. O tempo é `AUTO_CANCEL_MS` em `src/tools/chat-approval.ts`.

**Freios por dia (UTC):** 3 publicações ou reenvios, 5 edições, 3 exclusões, 10 comentários, 20 curtidas, 5 comentários apagados, 3 respostas automáticas. Page e interações: `pagina-e-interacoes.md`.

## Post em uma Page

`preparar_post` com `pagina` (número da Page que a conta administra). O post não entra na lista de métricas. Testado num post real: publicar, editar e apagar. **Não testado:** se uma Page consegue marcar pessoas.

Sem destino, o Zernio usa o padrão da conta. Se o padrão for uma Page, o servidor recusa publicar no "perfil".

## Depois de publicar e opções

- `tentar_de_novo` (post que falhou), `editar_post` (só o texto) e `apagar_post`: cada um com aprovação. Editar e apagar só acham o que foi publicado pelo Zernio (nos 500 mais recentes da lista dele).
- `link_de_envio` (reserva, só se o envio do arquivo anexado no chat falhar): página do Zernio que vale 30 minutos e um envio. Não confirmado se o arquivo continua no ar até um agendado sair.
- `preparar_post` aceita `repostar`, `sem_previa_de_link` e `enquete` (2 a 4 opções; 1, 3, 7 ou 14 dias).
- `importar_post`: traz pelo link um post feito fora do Zernio. `quando_postar`: horários e vida útil, até 92 dias.
- Cada arquivo passa por `POST /v2/media/validations` antes da prévia.

Confirmado no Zernio real: editar o texto e apagar (post em Page). Logo depois de editar, o Zernio ainda devolvia o texto antigo, por isso a prévia avisa que ele pode estar desatualizado. O resto desta seção não foi confirmado.

## Público, vários destinos e comentários

- `publico` e `paises_visiveis` só em Page. Os mínimos do LinkedIn (300) não dá para medir antes: vão como aviso. Ids de setor, função etc. são informados à mão (a busca exige permissão de anúncios).
- `destinos` (até 5) publica o mesmo post no perfil e/ou em Pages. Conta como **uma** publicação no limite diário. Não entra na lista de métricas, e editar ou apagar essas cópias é direto no LinkedIn.
- Comentários: **Comentários e mensagens: Ler e responder** em `/conexoes` (acrescenta `messaging:read messaging:write`). Quem não ativa continua como antes. Comentários não são guardados. Em perfil pessoal, só funcionam em posts publicados pelo Zernio. Para marcar num comentário ou resposta, escreva `@[link do perfil ou da empresa]`: a prévia mostra o nome, e nome deduzido é recusado. A documentação do Zernio diz que, se o LinkedIn recusar uma marcação numa resposta, ela sai como texto comum (não testado). A resposta automática marca do mesmo jeito. Páginas `/school/` e `/showcase/` são aceitas com aviso (a documentação não as cita). Se o Zernio falhar na resposta, repetir o mesmo texto em até 23 h usa a mesma chave.

Não confirmado no Zernio real: nada desta seção, inclusive se o plano da conta libera comentários e se o mesmo texto em vários destinos passa pela checagem de duplicado.

## Só um post real confirma

- O Zernio aceita o registro com `posts:read posts:write` e libera validar, publicar e ler o post.
- `platformPostId` ou `platformPostUrl` trazem um URN `share`/`ugcPost` (sem isso o post não é salvo para métricas).
- O formato de `mentionFormat` e se a marcação fica clicável. Marcar **pessoa** pode exigir que a conta administre uma página de empresa.
- Se o Zernio escapa os caracteres reservados.
- Se o primeiro comentário sai, e se uma falha só nele aparece em algum lugar (hoje não lemos isso).
- Se o `PATCH` sem opções apaga o primeiro comentário antigo (`primeiro_comentario: ""`).
- Se o agendado sai na hora, e o que `GET /v2/posts/{id}` devolve enquanto espera.
- Se o envio de arquivos aceita o nosso token, quanto dura o endereço temporário e se documentos, vídeo e capa saem certos.
- Se conferir o hash de um vídeo cabe no limite de CPU do plano grátis da Cloudflare (10 ms).

## Testar (depende do dono)

1. Em https://social-insight.SEU-SUBDOMINIO.workers.dev/conexoes, **Publicações: Ler e publicar** e **Salvar e autorizar**.
2. No Claude Code do terminal: "prepare um post com o texto …" e depois "publique o rascunho". Leia o formulário e aprove um post que você queira no ar.
3. "Qual o estado da publicação?" e abra o link.
4. Depois do texto, teste um agendado para daqui a 15 minutos (e cancele outro), uma imagem e um PDF.
5. Desativar em `/conexoes` se não for usar, e conferir os apps conectados no Zernio.

O formulário depende de o programa mostrá-lo de verdade: um programa mal-intencionado poderia responder por você.

Reduzir um acesso em `/conexoes` revoga a autorização atual antes de pedir a menor: a documentação do Zernio não diz que autorizar de novo com menos reduz a anterior.

## Níveis de acesso (`/conexoes`)

Publicações e Comentários têm três níveis cada: Desligado, Ler, e Ler e publicar (ou responder).
O Zernio separa os escopos de leitura e escrita por recurso, e comentários não dependem de posts
(`x-oauth-scopes` em `https://zernio.com/openapi-v2.json`: `GET /comments` aceita `messaging:read`).

- Publicações em "Ler" (`posts:read`): `estado_da_publicacao`. `publicar_post`, agendados, edição, exclusão,
  importação e envio de arquivos recusam.
- Comentários em "Ler" (`messaging:read`): `listar_comentarios` e `listar_respostas_automaticas`.
- Reduzir um nível revoga o acesso e pede ao Zernio só o que ficou.
- Fuso das preferências (padrão São Paulo): vale no agendamento e nas datas. Os dias das métricas são UTC.

Os níveis "Ler" nunca foram testados no Zernio real.
- Ao reduzir Comentários ou desconectar, o servidor pausa antes as respostas automáticas criadas por ele. As feitas
  no painel do Zernio não são tocadas.
- Voltar para a versão anterior com só Comentários ligado: desconecte antes, porque ela pede publicação junto.
