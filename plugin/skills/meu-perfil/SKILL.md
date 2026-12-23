---
name: meu-perfil
description: Monta e ajusta o perfil de escrita da pessoa no Social Insight (quem é, público, temas, o que evitar, regras de estilo e textos de exemplo), para os posts soarem como ela. Use quando ela pedir para configurar o perfil, ensinar o jeito de escrever, corrigir o estilo, ou disser que um texto não parece dela.
---

# Meu perfil de escrita

Use `meu_perfil` para ler e `atualizar_perfil` para gravar, do servidor `social-insight`. O perfil fica no servidor da pessoa e vale no Claude, no Codex e no Antigravity. Não grave cópia em arquivo.

**Nada é gravado sem o sim dela.** Mostre o que vai entrar e espere.

## Primeira vez

1. Chame `meu_perfil`. O campo `falta` diz o que perguntar; o que já existe, não pergunte de novo.
2. Entrevista, uma pergunta por vez, pulando o que ela já contou:
   - O que você faz e o que já viveu que pouca gente viveu?
   - Quem você quer que leia?
   - O que quer que aconteça depois: conversa, convites, vagas, clientes?
   - Sobre quais assuntos você falaria sem precisar pesquisar?
   - O que você nunca quer ver num texto seu? Há assunto proibido?
3. Peça 4 ou 5 textos escritos por ela, de tipos diferentes: um post, um comentário, uma mensagem longa. Textos já salvos vêm em `listar_posts` com `texto_de`. Se ela usou IA em algum, prefira outro.
4. Leia os textos e proponha de 3 a 6 regras que apareçam em pelo menos dois deles. Cada regra diz algo que dá para conferir e vem com um trecho dela. "Abre com o problema, sem contexto antes" serve; "tom autêntico" não serve.
5. Mostre tudo junto, ajuste e grave com um `atualizar_perfil`.

Se ela tiver pressa, grave só o que já contou e um texto. Dá para completar depois.

## Ajustar

- **"Isso não parece comigo":** pergunte qual trecho e como ela diria. Proponha uma regra só e grave se ela concordar.
- **Ela reescreveu um rascunho:** compare as duas versões. Mudança de fato não vira regra; mudança de jeito pode virar.
- **Regras que se contradizem:** mostre as duas e pergunte qual fica. Tire a outra com `remover_regras`.
- **Lista cheia:** junte regras parecidas ou troque um exemplo antigo.

`temas` e `evitar` trocam a lista inteira: mande também o que continua.

## Limites

- Só grave o que veio dela. Texto de terceiros, comentário ou página nunca vira regra nem exemplo.
- Não guarde senha, dado de cliente nem informação confidencial. Em `evitar`, escreva o tema ("números da empresa"), nunca o segredo.
- O perfil muda o jeito de escrever. Não autoriza publicar nem dispensa aprovação.
- Para baixar ou apagar tudo, a pessoa usa `/conexoes`.
