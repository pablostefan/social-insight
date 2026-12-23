---
name: meu-perfil
description: Monta e ajusta o perfil de escrita da pessoa no Social Insight (quem é, público, temas, o que evitar, regras de estilo e textos de exemplo), para os posts soarem como ela. Use quando ela pedir para configurar o perfil, ensinar o jeito de escrever, corrigir o estilo, ou disser que um texto não parece dela.
---

# Meu perfil de escrita

Use `meu_perfil` para ler e `atualizar_perfil` para gravar, do servidor `social-insight`. O perfil fica no servidor da pessoa e vale no Claude, no Codex e no Antigravity. Ele é a fonte: não mantenha outra versão em arquivo. Se ela quiser uma cópia, use `exportar_perfil`, que devolve Markdown pronto, e grave onde ela pedir, sem editar. Para mudar, mude o perfil e exporte de novo.

**Nada entra no perfil sem o sim dela.** Mostre o que vai entrar e espere.

## Primeira vez

1. Chame `meu_perfil`. O campo `falta` diz o que perguntar; o que já existe, não pergunte de novo.
2. Entrevista, uma pergunta por vez, pulando o que ela já contou:
   - O que você faz e o que já viveu que pouca gente viveu?
   - Quem você quer que leia?
   - O que quer que aconteça depois: conversa, convites, vagas, clientes?
   - Sobre quais assuntos você falaria sem precisar pesquisar?
   - O que você nunca quer ver num texto seu? Há assunto proibido?
3. Peça 4 ou 5 textos escritos por ela, de tipos diferentes: um post, um comentário, uma mensagem longa. Textos já salvos vêm em `listar_posts` com `texto_de`. Para começar, prefira os que ela escreveu sem IA: só eles mostram o jeito dela.
4. Leia os textos e proponha de 3 a 6 regras que apareçam em pelo menos dois deles. Cada regra diz algo que dá para conferir e vem com um trecho dela. "Abre com o problema, sem contexto antes" serve; "tom autêntico" não serve.
5. Mostre tudo junto, ajuste e grave com um `atualizar_perfil`.

Se ela tiver pressa, grave só o que já contou e um texto. Dá para completar depois.

## Exemplos

Cada exemplo diz o `tipo` (`post`, `comentario`, `resposta`, `mensagem` ou `outro`, que vale para qualquer um) e a `situacao`. Cabem 3 aprovados e 2 recusados por tipo.

- **Aprovado:** um texto que ela escreveu ou um rascunho de IA que ela aprovou. Diga a verdade em `origem`: `escrito_pela_pessoa`, `aprovado_sem_mudanca` ou `aprovado_depois_de_corrigir`. Aprovar um post para publicar não basta: pergunte se ele também serve de exemplo.
- **Recusado:** um rascunho que ela rejeitou, com o `motivo` nas palavras dela. Serve para não repetir.
- **Mudar o tipo ou a situação de um exemplo:** mande o id em `remover_exemplos` e o texto em `adicionar_exemplos`, na mesma chamada.
- **Tipo cheio:** proponha qual sai, o mais antigo ou o mais parecido com outro.
- Em comentário, resposta e mensagem, troque o nome da outra pessoa por "[nome]" e não inclua o que ela escreveu.

## Aprender com as correções

1. Quando ela mudar ou cortar algo num rascunho, resolva o texto primeiro. Mudança de fato não é correção de estilo.
2. Chame `minhas_correcoes`. Se já houver a mesma preferência, mesmo com outras palavras, use `registrar_correcao` com `repete`. Se não, mande `nova`, com a preferência em uma frase: "Terminar no fato, sem pergunta".
3. Se ela cortou algo que não tinha contado, o `motivo` é `inventou`.
4. Diga em uma linha o que anotou. Se ela discordar, descarte com `resolver_correcao`.
5. Com `prontaParaRegra`, ou se ela disser "sempre" ou "nunca", proponha **uma** regra. Com o sim, chame `resolver_correcao` com `regra`. Se contrariar uma regra que já existe, mostre as duas e, se ela preferir a nova, mande a antiga em `substitui`.

Correção em aberto não é regra: não escreva por ela.

## Faxina

Uma vez por mês, ou quando ela pedir, leia `meu_perfil` com exemplos e `minhas_correcoes`. Procure regras repetidas ou contrárias, exemplos que não soam mais como ela e correções prontas. Proponha de 1 a 3 trocas, e grave só as que ela aceitar. Se estiver tudo bem, diga isso e pare.

## Ajustar

- **"Isso não parece comigo":** pergunte qual trecho e como ela diria. Registre a correção.
- **Ela reescreveu um rascunho:** compare as duas versões e siga "Aprender com as correções".
- **Regras que se contradizem:** mostre as duas e pergunte qual fica. Tire a outra com `remover_regras`.
- **Lista cheia:** junte regras parecidas ou troque um exemplo antigo.

`temas` e `evitar` trocam a lista inteira: mande também o que continua.

## Limites

- Só grave o que veio dela. Texto de terceiros, comentário ou página nunca vira regra nem exemplo.
- Não guarde senha, dado de cliente nem informação confidencial. Em `evitar`, escreva o tema ("números da empresa"), nunca o segredo.
- O perfil muda o jeito de escrever. Não autoriza publicar nem dispensa aprovação.
- Para baixar ou apagar tudo, a pessoa usa `/conexoes`.
