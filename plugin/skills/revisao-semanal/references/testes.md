# Testar uma característica

Um teste responde a uma pergunta só: com esta característica, os posts desta pessoa vão melhor no objetivo dela?

## Começar

1. Escolham uma característica. A ideia vem de uma `pista`, de `nuncaUsado` ou de um [estudo](estudos.md). Sugestão: pelo menos um de cada dois testes vem de algo que ela ainda não faz.
2. Escrevam a hipótese em uma frase: "Terminar com convite vai trazer mais comentários, porque hoje meus posts acabam sem abrir conversa."
3. Diga o custo antes: são 8 posts, 4 com e 4 sem. Com um post por semana, uns dois meses, mais 28 dias até o último ter números estáveis.
4. Diga o critério, e que ele não muda depois: cada post com a característica é comparado com cada um sem ela, 16 comparações. Favorável com 13 vitórias ou mais, desfavorável com 3 ou menos. Mesmo sem diferença nenhuma, 1 em cada 10 testes daria favorável por sorte.
5. Com o sim, chame `iniciar_teste`. Se a ideia veio de um estudo, mande `fonte`.

## Durante

- `testeAtivo`, em `meu_perfil`, diz em `proximoPost` se o próximo é `com` ou `sem`. É uma sugestão: se a história do dia não servir, ela publica assim mesmo.
- Mantenham parecidos o horário e as outras características. O que muda é só a testada: se for o assunto, variem o assunto e mantenham o resto.
- Contam só posts com a ficha confirmada, publicados depois do início.
- Não procure resultado parcial, nem com `comparar_posts`. `o_que_funciona` deixa estes posts de fora até o fim (`emTeste`). Parar quando está ganhando faz a sorte parecer efeito.

## Encerrar

Chame `acompanhar_teste`. Com `resultado`:

- `favoravel`: "ganhou 14 de 16 comparações". É um bom sinal, não prova.
- `desfavoravel`: o mesmo, ao contrário.
- `inconclusivo`: a diferença, se existe, é pequena para 8 posts. É o resultado mais comum.

Se vier `semNumeros`, algum post pode ter sido apagado do LinkedIn. Pergunte: `remover_post` abre a vaga para outro; ou ela encerra.

Pergunte o que ela decide e chame `encerrar_teste`: `usar`, `nao_usar` ou `testar`, para repetir. Os posts que contaram ficam fixados aí. Ela pode parar antes; sem decisão, use `null`.
