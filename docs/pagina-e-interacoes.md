# Page, interações e resposta automática

Aprovado pelo dono em 2026-12-23 ("Adicionar tudo") e no ar desde 2026-12-23. Permissões e limites: [Funcionalidades, permissões e limites](../plugin/skills/escrever-post/references/funcionalidades.md).
Contrato: `https://zernio.com/openapi-v2.json`. **Só testado com Zernio simulado.**

| Ferramenta | O que faz | Precisa | Aprovação | Limite/dia |
| --- | --- | --- | --- | --- |
| `metricas_da_pagina` | impressões, cliques, interações, seguidores ganhos, visitas | conta da Page | não (leitura) | |
| `publico_da_pagina` | seguidores por cargo, senioridade, setor, tamanho, país | conta da Page | não | |
| `ver_reacoes` | quem reagiu a um post de Page | conta da Page | não | |
| `seguidores_de_empresa` | seguidores de qualquer página de empresa | | não | |
| `curtir` | reage (ou retira) em post ou comentário | Comentários: Ler e responder | sim | 20 |
| `apagar_comentario` | apaga, sem volta | Comentários: Ler e responder | sim | 5 |
| `comentar` com `mencionar_autor` | resposta marcando quem comentou | Comentários: Ler e responder | sim | 10 |
| `criar_/alterar_resposta_automatica` | comenta sozinha, num post, por palavra-chave | Comentários: Ler e responder | sim | 3 |
| `pausar_resposta_automatica` | desliga | Comentários: Ler e responder | não | |
| `apagar_resposta_automatica` | apaga | Comentários: Ler e responder | sim | |
| `listar_respostas_automaticas` | ver | Comentários: Ler | não | |

## O que autorizar

- **No nosso servidor:** nada novo. Curtir, apagar comentário e resposta automática usam **Comentários e mensagens: Ler e responder** em `/conexoes` (`messaging:read messaging:write`), que vem desligado.
- **No Zernio, para métricas, público e reações de Page:** o LinkedIn só entrega isso a uma conta conectada **como a Page**. Crie outro perfil no Zernio e conecte o LinkedIn nele escolhendo a Page. A conta do perfil pessoal fica como está. Pode haver custo de mais uma conta.
- **Se aparecer `linkedin_reconnect_required`:** reconecte a conta no Zernio (permissões de interação).

## Resposta automática

Responde em público com o texto aprovado a todo comentário com uma das palavras (palavra inteira). Não manda mensagem privada (o LinkedIn não permite). A API não tem teto de respostas; o servidor limita a **3 ligadas**, cada uma presa a um post. No perfil a resposta sai cerca de 20 minutos depois; numa Page conectada por administrador, em segundos. Desligada até você criar uma.

Aceita risco: depois de ligada, qualquer pessoa que escreva a palavra faz a sua conta comentar.

## Não confirmado no Zernio real

Tudo nesta página. Em especial: se a sua conta libera a automação, se o LinkedIn aceita o URN do post nela, os nomes das métricas de Page e o formato do público.

## Fora

LinkedIn Ads e mensagem privada.

Em post de Page, informe `pagina` em `listar_comentarios`, `comentar`, `curtir` e `apagar_comentario` para agir como a Page (só ela apaga comentário alheio). Alterar ou religar só vale para resposta automática criada aqui.
