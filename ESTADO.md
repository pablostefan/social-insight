# Estado do projeto

Atualizado em 2026-12-24. `npm run check`: 224 testes passando. Etapa por etapa, até aqui: `docs/historico/etapas-ate-2026-12-23.md`.

## Hoje

- Plugin 0.6.1: 49 ferramentas e quatro skills (`escrever-post`, `meu-perfil`, `pauta`, `revisao-semanal`).
- No ar na Cloudflare, versão `03725b44-8b5f-4b5a-9589-4e6ebc845010`. Voltar:
  `npx wrangler rollback db15f5d9-d2f4-44d7-9719-0c1bef5546cd --config wrangler.local.jsonc --env production`.
- Código no `main` do GitHub desde 2026-12-23.
- O dono pretende mexer pouco aqui daqui em diante e usar o plugin a partir de outra pasta.

## O que já foi provado

A tabela "Provado", em `plugin/skills/escrever-post/references/funcionalidades.md`, é a referência única. Em resumo:

- Com a conta real: métricas do período; publicar, editar e apagar na Page; agendar e cancelar; gravar, ler e exportar o perfil de escrita.
- Também com a conta real: métricas de um post feito fora do Zernio, pelo URN `share`, sem importar.
- Só com o Zernio simulado: comparar posts, publicar no perfil pessoal na hora, documento, vídeo, enquete, repost, comentários.

## Falta

- Marcação em comentário, resposta, resposta automática e páginas `/school/` e `/showcase/`: no ar, mas só testada com o Zernio simulado. Um teste real precisa marcar alguém, com o ok do dono.
- Instalar o plugin nos três programas e entrar com a conta (`plugin/README.md`). Uma conversa inteira no Antigravity nunca foi testada.
- Registrar uma correção real.
- Aceitar o link com `activity`, que é o do navegador: hoje `desempenho_post` recusa, e a pessoa precisa do link curto ou do código de incorporar.
- Conferir no painel da Cloudflare o consumo de CPU (grátis: 10 ms) e os logs.
- `/conexoes` deu 500 em alguns pedidos logo depois de um deploy, causa não confirmada; a tela com login nunca foi aberta no endereço publicado.
- `POST` sem corpo em `/conexoes/*` responde 500 em vez de 400.
- Para abrir a outras pessoas: autorização por escrito do Zernio, regra de acesso no lugar do id único, política de privacidade e termos.

## Próximo passo

Usar o plugin num post de verdade e corrigir o que aparecer.

## Comandos

- `npm install` (Node 22 ou mais novo)
- `npm run dev` (http://localhost:8788)
- `npm run check`
- `npm run plugin` (monta o pacote em `dist/marketplace`)
- `npm run deploy` (só com o sim do dono)
