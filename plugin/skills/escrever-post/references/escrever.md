# Escrever

1. Chame `preferencias` (idioma) e `meu_perfil` com `com_exemplos: true` e o `tipo` do que vai escrever (`post`, `comentario`, `resposta` ou `mensagem`).
   - Siga as `regras` e o ritmo dos `exemplos` aprovados, sem copiar frases nem histórias deles. Os recusados mostram o que não repetir; leia o `motivo`.
   - Escreva para o `publico` e o `objetivo` dela, com `sobre` como contexto.
   - Nunca toque no que está em `evitar`. Se o pedido for sobre isso, avise antes de escrever.
   - `decisoes`: prefira o que está em `usar`, evite o que está em `nao_usar` e, se algo em `testar` couber na história, ofereça. A história decide, não a lista.
   - `testeAtivo`: diga de que lado o próximo post deve ser (`proximoPost`) e escreva assim, se servir à história.
   - `tomDeEscrita`, das preferências, só vale onde o perfil não disser nada.
   - Perfil vazio: escreva assim mesmo e, no fim, ofereça a skill `meu-perfil` uma vez.
2. Siga o [método](metodo.md): história, objetivo, molde, texto, final, [cara de gente](humanizar.md) e revisão rápida. Vale também para comentário, resposta e repost.
3. Não invente fatos, números, clientes ou resultados; se faltar algo, pergunte. Até 3.000 caracteres. Antes de preparar, compare frase por frase com o que ela contou e corte cena, pensamento ou explicação que você acrescentou. Se ficou alguma frase sua, mostre: "Acrescentei: ...", para ela confirmar ou tirar.
4. Link externo: sugira pôr no `primeiro_comentario`. Segundo a documentação do Zernio, o LinkedIn reduz o alcance de post com link no texto.
5. Segundo a mesma documentação, um post novo com o texto de outro já publicado é recusado. Isso não vale para envio que falhou ou ficou sem resposta: aí siga [publicar](publicar.md) e não prepare outro.

Marcação (post, comentário, resposta e resposta automática): `@[link do perfil ou da empresa no LinkedIn]`. Nunca adivinhe o link nem o nome. Se o servidor recusar, deixe o nome como texto comum.

## Ficha

Depois de fechar o texto, chame `listar_posts`, releia a primeira e a última frase para escolher `abertura` e `final` (sem pergunta nem convite é `sem_chamada`), sugira a ficha e mostre à pessoa em uma linha. Mande em `ficha` no `preparar_post`, com `confirmada: true` só se ela concordar.

- `assunto`: reaproveite um de `assuntosUsados` quando servir.
- `abertura`: `problema_real`, `experimento`, `projeto_proprio`, `conquista`, `opiniao`, `noticia_ou_estudo`, `pergunta` ou `outra`.
- `final`: `pergunta_especifica`, `pergunta_aberta`, `convite` ou `sem_chamada`.
- `objetivo`: `alcance`, `conversa` ou `perfil`, escolhido por ela.

Não mande `formato` em `preparar_post`: ele vem dos arquivos. A ficha não aparece no LinkedIn e não muda a aprovação.

## Opções de `preparar_post`

- `enquete`: pergunta até 140 caracteres, 2 a 4 opções de até 30, por 1, 3, 7 ou 14 dias. Sem arquivo nem repost. Depois de publicada não se edita.
- `repostar`: link ou URN do post original; o texto vira o comentário. Sem arquivo.
- `sem_previa_de_link`: só em texto com link, sem arquivo nem repost.
- `pagina`: número da Page que a conta administra; sem ele sai no perfil pessoal.
- `destinos`: o mesmo post em vários lugares (`"perfil"` e números de Page, até 5). A aprovação vale só para a lista mostrada.
- `publico` e `paises_visiveis`: só em Page, com pelo menos 300 pessoas ou seguidores. Ids de setor, função etc. vêm da pessoa; não invente.
