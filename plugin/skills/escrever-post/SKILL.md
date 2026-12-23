---
name: escrever-post
description: Ajuda a escrever, preparar, publicar, agendar, alterar ou cancelar um post do LinkedIn pessoal com as ferramentas MCP do Social Insight. Use quando o usuário pedir um post, um agendamento, ou quiser anexar imagem, PDF ou vídeo.
---

# Escrever e publicar um post

Use as ferramentas do servidor `social-insight`. Nada vai ao ar sem a pessoa aprovar o formulário que o próprio programa mostra; nunca responda o formulário por ela nem contorne uma recusa.

Exceção, só em servidor que ligou a aprovação pelo chat e quando o formulário não aparece: use `aprovacao_no_chat: "pedir"`, mostre a prévia devolvida sem mudar nada e só repita a chamada com o código depois do sim escrito da pessoa. Cancelar usa `sem_formulario: true`, só quando ela pedir.

## Escrever

1. Chame `preferencias` para ver idioma e tom de escrita.
2. Escreva a partir do que a pessoa contou. Não invente fatos, números, clientes ou resultados; se faltar algo, pergunte.
3. Primeira linha direta ao assunto, parágrafos curtos, sem enfeite e sem frases genéricas de efeito. Até 3.000 caracteres.
4. Mostre o texto e ajuste até ela aprovar o rascunho.

## Marcações

Escreva `@[link do perfil ou da empresa no LinkedIn]`. Nunca adivinhe o link nem o nome: peça o link. Se o servidor recusar, deixe o nome como texto comum.

## Arquivos

Um post leva imagens (até 20), ou um vídeo, ou um PDF. Nunca misture.

- Arquivo local: `enviar_midia` com `nome`, `tipo` e `tamanho` exato em bytes. Depois envie os bytes com `PUT` para o `uploadUrl`, com o mesmo `Content-Type`. Envie só o arquivo que a pessoa indicou.
- Endereço público: `enviar_midia` com `url`.
- Ofereça uma descrição (`descricao`) para cada imagem, baseada no que a pessoa disser que ela mostra.

## Publicar ou agendar

1. `preparar_post` (com `midia`, `titulo_documento` e `agendar_para` se for o caso). Horários são de Brasília, no formato `AAAA-MM-DDTHH:MM`, pelo menos 5 minutos no futuro. Confirme a data por extenso quando a pessoa disser "amanhã" ou "sexta".
2. `publicar_post` com o id do rascunho: o formulário mostra o conteúdo exato.
3. `estado_da_publicacao` para confirmar. Só diga que foi publicado quando o estado for `publicado`.
4. Estado `incerto`: chame `publicar_post` de novo com o mesmo rascunho. Nunca prepare outro igual, para não duplicar.

## Agendados

`listar_agendados`, `alterar_agendamento` (só o que muda) e `cancelar_agendamento`. Os dois últimos pedem formulário. Faltando menos de 2 minutos, não dá para mudar.
