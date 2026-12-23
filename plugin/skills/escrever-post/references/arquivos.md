# Arquivos

Um post leva **um** tipo só: até 20 imagens, ou um vídeo, ou um documento. Nunca misture.

Limites segundo a documentação do Zernio para perfil pessoal: vídeo até 10 minutos; documento até 100 MB e 300 páginas. Documento pode ser PDF, Word ou PowerPoint (até 100 MB). O nosso servidor aceita vídeo até 100 MB. Tamanhos de imagem recomendados: 1200x627, 1080x1080 ou 1080x1350. Vídeo aceita `capa` (id de uma imagem).

Repasse os avisos da prévia: duração, quadros por segundo e páginas não são conferidos.

Padrão: a pessoa anexa o arquivo no chat.

- Arquivo local: `enviar_midia` com `nome`, `tipo` e `tamanho` exato em bytes; envie os bytes com `PUT` para o `uploadUrl`, com o mesmo `Content-Type`. Só o arquivo que ela indicou.
- Endereço público: `enviar_midia` com `url`.
- Reserva, só se os dois falharem: `link_de_envio` (página do Zernio, 30 minutos, um envio); depois chame de novo com o `link` para pegar os ids.

Ofereça uma `descricao` (até 300 caracteres) para cada imagem, baseada no que a pessoa disser que ela mostra.
