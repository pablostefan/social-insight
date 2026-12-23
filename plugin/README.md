# Plugin Social Insight (protótipo P1)

Protótipo (etapa **P1**). Empacota o MCP remoto do Social Insight e a skill compartilhada `revisao-semanal` sem nenhum segredo dentro do pacote.

## O que tem nesta pasta

- **Servidor MCP (somente leitura):** `https://social-insight.SEU-SUBDOMINIO.workers.dev/mcp`
- **Skill compartilhada:** `skills/revisao-semanal/SKILL.md`
- **Claude Code:** `.claude-plugin/plugin.json` e `.mcp.json`
- **Codex:** `.codex-plugin/plugin.json` e `mcp.json`
- **Antigravity:** `.antigravity-plugin/plugin.json` e `mcp_config.json`

Os manifestos ficam em subpastas separadas para conviverem no mesmo pacote sem conflito de campos. Nenhum arquivo contém tokens, chaves ou senhas: a autenticação acontece via OAuth no servidor remoto.

Antes, copie `.mcp.json.example`, `mcp.json.example` e `mcp_config.json.example` sem o `.example` e troque o endereço pelo do seu servidor.

## Como testar a instalação local (critério de pronto de P1)

1. **Claude Code:** aponte o diretório `plugin/` como plugin local / marketplace de teste e verifique se o servidor `social-insight` e a skill `revisao-semanal` aparecem.
2. **Codex:** carregue `plugin/` usando o manifesto `.codex-plugin/plugin.json` e `mcp.json` e confirme que as 13 ferramentas MCP (quando publicadas) respondem igual.
3. **Antigravity:** instale ou copie `plugin/` (com `.antigravity-plugin/plugin.json` e `mcp_config.json`) em um diretório de plugins local e confirme a descoberta do MCP e da skill `revisao-semanal`.

Após validar os três programas, teste o prompt: *"Faça minha revisão semanal do LinkedIn"* e confira se os números batem nos três.

## Escopo atual

Somente leitura por padrão no Zernio (`accounts:read analytics:read`). Inclui `preferencias` (P2), `ensaio_formulario` (P3), `preparar_post` (P4) e publicação opcional com autorização incremental e elicitation (`publicar_post` e `estado_da_publicacao`, P5) — pendentes de deploy e testes reais descritos em `docs/publicacao.md`.
