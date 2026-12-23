# Plugin Social Insight

Instala de uma vez o servidor MCP e duas skills (textos que ensinam a IA a fazer uma tarefa): `revisao-semanal` e `escrever-post`. Você precisa ter o seu servidor publicado (veja o [README](../README.md)). O pacote não leva tokens nem senhas: o login acontece no navegador.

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

Se você já tinha ligado o servidor direto no programa, remova essa ligação para as ferramentas não aparecerem duas vezes.

## O que foi conferido

| Programa | Situação |
| --- | --- |
| Claude Code | instalou numa configuração de teste, com as 2 skills e o servidor listados |
| Codex | instalou numa configuração de teste e o servidor apareceu; login não testado |
| Antigravity | só `agy plugin validate`; a instalação não foi testada |

Em nenhum dos três o plugin foi usado numa conversa, e o formulário de aprovação só foi visto no Claude Code.
