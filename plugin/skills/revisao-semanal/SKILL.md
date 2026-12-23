---
name: revisao-semanal
description: Faz a revisão semanal do LinkedIn pessoal usando as ferramentas MCP do Social Insight (somente leitura). Use quando o usuário pedir revisão semanal, balanço da semana ou resumo recente do LinkedIn.
---

# Revisão semanal do LinkedIn

Use apenas as ferramentas MCP do servidor `social-insight`. Nunca invente números nem salve métricas em arquivos locais (regra de 48 h do LinkedIn).

Permissões, limites e o que já foi provado: [funcionalidades](../escrever-post/references/funcionalidades.md).

## Passo a passo

1. **Período:** calcule os últimos 7 dias fechados em **UTC** (`AAAA-MM-DD`). Se o usuário quiser comparação e o limite de leituras permitir, inclua também os 7 dias imediatamente anteriores (o servidor limita a 100 leituras/hora).
2. **Resumo da conta:** chame `resumo_do_periodo` com `inicio` e `fim` da semana. Se a ferramenta pedir autenticação ou indicar Zernio desconectado, chame `conexoes` e oriente o usuário a abrir o endereço exibido em `/conexoes`.
3. **Série diária:** chame `serie_diaria` para a mesma janela de 7 dias com `alcance: true` (7 ≤ 31 dias).
4. **Posts salvos:** chame `listar_posts`. Se houver posts publicados no período (use `data`), chame `comparar_posts` com os URNs ou apelidos desses posts (até 10). Se o usuário mencionar um post específico fora da lista, use `desempenho_post`.

## Regras obrigatórias na análise

- **Alcance:** nunca some o alcance diário para estimar o alcance da semana. O alcance do período vem exclusivamente de `resumo_do_periodo`.
- **Valores ausentes:** trate `null` como dado indisponível, nunca como zero.
- **Cliques em perfil pessoal:** no Zernio, cliques só existem em página de empresa; em perfil pessoal vêm como `null`. Não interprete isso como "zero cliques".
- **Métricas de post:** os números de `comparar_posts`, `desempenho_post` e `postsSalvosNoPeriodo` são acumulados desde a publicação, não apenas dentro da semana.
- **Data estimada:** quando `dataEstimada` for `true`, avise que a data veio do ID do post (em posts agendados pode ser a data de criação).
- **Fuso horário:** deixe claro que as datas estão em **UTC**.

## Formato da resposta

Responda em português do Brasil, de forma curta e direta:

1. **Visão geral da semana (UTC):** impressões, alcance, reações, comentários, compartilhamentos, salvamentos, envios e comparação com a semana anterior (quando consultada).
2. **Seguidores:** total no fim do período e saldo (`noFim`, `saldo`).
3. **Série diária:** melhor dia e pior dia de impressões (e alcance/saldo de seguidores quando disponíveis).
4. **Posts salvos:** tabela curta ou lista com apelido/data, impressões, reações, comentários, visitas ao perfil (lembrando que são acumulados). Se não houver posts salvos no período, avise e sugira `salvar_post`.
5. **Próximos passos:** 1 a 3 hipóteses práticas baseadas nos números mostrados (sem afirmar causalidade onde a amostra é pequena).
