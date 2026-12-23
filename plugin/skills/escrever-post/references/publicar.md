# Aprovar, publicar e agendar

1. `preparar_post` (com `midia`, `titulo_documento`, `agendar_para` se for o caso). Horários no fuso das preferências, `AAAA-MM-DDTHH:MM`, ao menos 5 minutos no futuro. Sugira dia e hora em uma linha: primeiro o que estiver nas `regras` dela, depois `quando_postar`, com o aviso de amostra que vier. Sem nenhum dos dois, pergunte. Se agora for uma hora ruim para ela, ofereça agendar. Confirme a data por extenso quando ela disser "amanhã" ou "sexta".
2. `publicar_post` com o id do rascunho. Na resposta, `aprovadoPor` diz se o sim veio do formulário ou do chat.
3. `estado_da_publicacao` para confirmar.

## Aprovação

Sempre por botão. O formulário do programa é o caminho preferido. Se ele não aparecer e o servidor tiver a aprovação pelo chat ligada: chame com `aprovacao_no_chat: "pedir"`, mostre a prévia devolvida sem mudar nada, pergunte com o botão de pergunta do programa (se não houver, peça o "sim" por escrito) e só com o sim repita a chamada com o código. Vale uma vez, por 30 minutos.

## Quando algo falha

- Estado `incerto`: chame `publicar_post` de novo com o mesmo rascunho.
- Estado `falhou`: confira no LinkedIn se não saiu e use `tentar_de_novo` no mesmo rascunho. Nunca prepare outro igual, para não duplicar.

## Agendados

`listar_agendados` (mostra também os que falharam), `alterar_agendamento` (só o que muda) e `cancelar_agendamento` (pelo chat: `sem_formulario: true`, só quando ela pedir). Faltando menos de 2 minutos, não dá para mudar.
