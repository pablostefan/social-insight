# Marcar pessoas e empresas: links, nomes e caracteres

Vale para qualquer ferramenta (Claude Code, Codex, Antigravity) e para o código do servidor.

## Regra

1. **Link:** decodificar uma vez (`%C2%AE` vira `®`), tirar `?parâmetros` e `#âncora`, e deixar a biblioteca codificar o pedido. Nunca codificar duas vezes.
2. **Nome:** exatamente como o LinkedIn devolve, sem mudar maiúsculas, acentos, emoji ou símbolos.
3. **Nome deduzido:** se o Zernio avisar (`warning`) que deduziu o nome do link, recusar.
4. **Caracteres reservados** do formato de texto do LinkedIn (Little Text): `| { } @ [ ] ( ) < > # \ * _ ~` e o acento grave. Para sair como texto levam `\` na frente, mas só uma camada pode escapar. Não sabemos se o Zernio já faz isso: o servidor não escapa, e testamos antes de publicar texto com eles.
5. **Sem identificador:** avisar que sai como texto comum. Nunca adivinhar.

## Observado (2026-12-22, só leitura; nome fictício)

| Link enviado | Nome devolvido |
| --- | --- |
| com `®` literal | `Maria Souza, CFP®` (certo) |
| com `%C2%AE` (o pedido foi codificado de novo) | `Maria Souza Cfp®`, deduzido do link, com aviso |

O identificador foi o mesmo nos dois casos.

## O Zernio escapa os reservados? (conferido em 2026-12-23)

**Sem resposta documentada.** Por isso o servidor continua sem escapar (duas camadas fariam aparecer `\` no post) e só avisa no formulário.

- Sem menção a isso: páginas de LinkedIn e de marcação em docs.zernio.com, changelog do LinkedIn (até cerca de 2026-01) e busca na documentação.
- Indício, não garantia: o guia público do próprio Zernio para quem integra direto no LinkedIn manda escapar esses caracteres (<https://github.com/zernio-dev/social-media-api-best-practices>, "LinkedIn Text Escaping"). Sugere que o serviço deles faz o mesmo, mas não diz o que a API faz com o `content`.
- Não conferido: o OpenAPI completo e o código dos SDKs.
- Falta: publicar um post real com `( ) _ #` e comparar.

## Documentado

- Formato `@[Nome](urn:li:person:ID)` e caracteres reservados: <https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/little-text-format>
- A marcação de pessoa só vira link se o texto for o primeiro nome, o último ou o nome completo, com as mesmas maiúsculas: <https://docs.zernio.com/linkedin-mentions/get-linkedin-mentions>

## Suposto, a testar

- A causa do nome deduzido foi a codificação dupla.
- Se o Zernio escapa os reservados.
- Como escapar `( )` e `[ ]` dentro do nome.
- Se a marcação fica clicável no post publicado.

## Casos de teste

| Caso | Esperado |
| --- | --- |
| acentos, emoji, `®` literal, `®` codificado | nome real |
| parênteses, hífen, nome composto | nome real |
| barra final, parâmetros | mesmo resultado do link limpo |
| link codificado duas vezes | recusar |
| nome deduzido do link | recusar |
| texto com reservados | publica sem `\` visível |
