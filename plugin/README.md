# Plugin Social Insight

Instala de uma vez o servidor MCP e quatro skills (textos que ensinam a IA a fazer uma tarefa): `meu-perfil`, `pauta`, `escrever-post` e `revisao-semanal`. Você precisa ter o seu servidor publicado (veja o [README](../README.md)). O pacote não leva tokens nem senhas: o login acontece no navegador.

## Montar

```bash
npm run plugin
```

Usa o `subdomain` do `deploy.local.json`. Para outro endereço: `npm run plugin -- https://social-insight.seu-subdominio.workers.dev`. O resultado fica em `dist/marketplace` (fora do git). Não apague a pasta depois de instalar.

## Instalar

Claude Code:

```bash
claude plugin marketplace add ./dist/marketplace
```

```bash
claude plugin install social-insight@social-insight
```

Codex:

```bash
codex plugin marketplace add ./dist/marketplace
```

```bash
codex plugin add social-insight@social-insight
```

Antigravity:

```bash
agy plugin install ./dist/marketplace/social-insight
```

Depois de instalar, entre na conta: no Claude Code, `/mcp` e autentique `social-insight`; no Codex, `codex mcp login social-insight`; no Antigravity, Plugins > Installed > MCP Servers > Authenticate. No Codex e no Antigravity, este passo com o plugin ainda não foi testado.

Se você já tinha ligado o servidor direto no programa, remova essa ligação para as ferramentas não aparecerem duas vezes.

## O que foi conferido

| Programa | Situação |
| --- | --- |
| Claude Code | instalou numa configuração de teste, com as skills da versão 0.4.0 (eram duas) e o servidor listados; a 0.6.0 ainda não foi instalada |
| Codex | instalou numa configuração de teste e o servidor apareceu; login não testado |
| Antigravity | só `agy plugin validate`; a instalação não foi testada. Com as skills e um servidor simulado postos à mão numa pasta, listou as 45 ferramentas e as 4 skills |

No Claude Code (plugin) e no Codex (skills postas à mão), uma pessoa fictícia usou perfil, escrita e rascunho com um Zernio simulado. Com o servidor publicado, o plugin ainda não foi usado numa conversa, e o formulário de aprovação só foi visto no Claude Code.
