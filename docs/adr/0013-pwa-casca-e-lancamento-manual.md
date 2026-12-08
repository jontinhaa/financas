# 0013 — PWA só com a casca, cabeçalhos de segurança e lançamento manual

Status: aceito (2026-12-07)

## Contexto
A fatia 3 torna o app instalável e traz contas, categorias e lançamento manual. Isso levanta quatro perguntas:
- O que o service worker pode guardar num app de dinheiro com sessão no `localStorage`?
- Como fechar a porta do XSS, que leria o token da sessão?
- Vale manter a fila de lançamentos sem internet prometida no ADR 0002?
- Onde validar o que o formulário manda, sem pesar a carga inicial?

## Decisão

### PWA
- **O service worker guarda só a casca:** HTML, JS, CSS, ícones e a fonte latina (`vite-plugin-pwa`, modo `generateSW`). `runtimeCaching` fica vazio de propósito. Nenhuma resposta de `/rest`, `/auth` ou `/functions` vai para o cache: saldo e lançamentos nunca ficam salvos no aparelho fora do controle do Supabase.
- **Versão nova só com o "sim" da pessoa** (`registerType: 'prompt'`). O aviso "Saiu uma versão nova do app." tem os botões Depois e Atualizar. Recarregar sozinho no meio de um formulário perderia o que foi digitado.
- **Qualquer saída limpa o cache em tempo de execução** (`clearRuntimeCaches`): botão Sair, outra aba, conta excluída, sessão revogada ou vencida. Fica só o precache da casca, que não tem dado pessoal. Hoje esse cache já nasce vazio. A limpeza existe para que uma regra de cache futura não esqueça esse passo.
- **Sem internet:** as telas já abertas continuam na tela, com um aviso fixo. Lançar e editar só com conexão (ver "Fila offline adiada").
- **Ícones gerados uma vez** de `public/icon.svg` com `@vite-pwa/assets-generator` (via `pnpm dlx`, sem virar dependência). O ícone maskable não tem margem branca.

### Cabeçalhos (`apps/web/vercel.json`)
- **CSP sem nada inline em script:** `script-src 'self'`, `connect-src 'self' https://*.supabase.co` (no repositório público; a instância própria troca o curinga pelo host exato do projeto), `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`, `form-action 'self'` e `upgrade-insecure-requests`. `style-src` aceita `'unsafe-inline'` porque o radix-ui põe estilo no atributo `style` (posição de popover). Estilo inline não executa código.
- **Outros cabeçalhos:** HSTS de 2 anos, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy` fechando câmera, microfone, localização, pagamento e USB, e `Cross-Origin-Opener-Policy: same-origin`.
- **Cache HTTP:** `/assets/*` imutável (o nome tem hash). `/sw.js` sem cache, para a versão nova ser vista na hora.
- **Um teste trava a CSP** (`securityHeaders.test.ts`). Afrouxar uma diretiva quebra o CI.

### Fila offline adiada (reabre o ADR 0002)
O ADR 0002 dizia que lançamentos feitos sem internet entrariam numa fila. **Isso fica para depois da fatia 7.** Motivos:
- Uma fila no aparelho guarda valor, descrição e conta fora do banco, no IndexedDB, que qualquer script na origem lê. Isso contraria a regra de guardar só a casca.
- A sessão `aal2` expira. Lançamentos feitos offline podem precisar de um novo desafio TOTP antes de sincronizar, um fluxo que ainda não existe.
- O bot do Telegram (fatia 7) cobre o caso real de "lançar na rua sem abrir o app" com o próprio app do Telegram, que guarda a mensagem e envia quando a conexão volta.
- Sem conflito de edição, a fila seria simples, mas a deduplicação por hash só chega com a importação (fatia 4). Sincronizar sem ela arrisca lançamento em dobro.

### Contas, categorias e lançamentos
- **Saldo inicial é coluna da conta** (`accounts.opening_balance_cents`), não um lançamento falso. O saldo de cada conta é saldo inicial + soma dos lançamentos, calculado no core (`balancesByAccount`).
- **Árvore de categorias de um nível só**, com a mãe do mesmo tipo (gasto ou receita). Quem garante é o trigger `private.check_category_tree`, não só a tela.
- **Valor com sinal no banco:** gasto negativo e receita positiva. A pessoa digita sem sinal e escolhe o tipo; `signedAmount` do core aplica o sinal.
- **Validação em dois lugares só:** o formulário valida com Zod (mensagens em pt-BR) e o banco confere com `check`, FK composta e RLS. O adaptador do Supabase não revalida com Zod. O banco já é a barreira, e o Zod fora do adaptador sai da carga inicial.
- **Leitura paginada:** o PostgREST corta em 1000 linhas (`max_rows`) sem avisar. Toda listagem que soma (saldos, lançamentos do mês) busca em páginas de 1000 até acabar. Um teste de integração com 1.205 lançamentos prova isso.

### Carga inicial
- **Toda tela é lazy**, inclusive as do login. O Zod vai para um pedaço próprio, baixado só com os formulários. O core é marcado `sideEffects: false` para o bundler descartar o que a tela não usa.
- **Resultado:** cerca de 197 KB gzip na primeira carga (meta de 200 KB).

## Alternativas consideradas
- **Cache da API com `NetworkFirst`:** abriria saldos sem internet, mas deixaria dados financeiros no Cache Storage do aparelho, legíveis por qualquer script da origem e fora da limpeza do Supabase.
- **Fila offline já nesta fatia:** ver os motivos acima. Volta a ser avaliada depois do bot.
- **Saldo inicial como lançamento "Saldo inicial":** sem coluna nova, mas sujaria o resumo do mês (uma "receita" que não é receita) e cada relatório teria de filtrá-lo.
- **CSP com `nonce`:** exigiria servidor gerando HTML. A SPA estática não tem script inline, então `'self'` basta.
- **Zod também no adaptador:** uma terceira checagem igual à do formulário, que pesaria cerca de 22 KB gzip na carga inicial sem barrar nada que o banco já não barre.

## Consequências
- Sem internet, o app abre e mostra o que já estava na tela, mas não lança. O aviso diz isso com todas as letras.
- A CSP sozinha não impede que um script injetado leve o token embora navegando a página para fora; ela fecha o caminho mais simples (`fetch` para outro servidor). A barreira principal continua sendo não ter script de fora nem HTML injetado.
- Domínio próprio para o Supabase (fora de `*.supabase.co`) exige acrescentar o domínio ao `connect-src` do `vercel.json`, senão o app não fala com a API.
- Script ou estilo vindo de fora (CDN, fonte do Google, analytics) quebra pela CSP. É de propósito: entra só com mudança no `vercel.json` e no teste.
- Toda listagem nova que soma valores precisa usar a paginação (`fetchAllPages`), ou o total sai errado acima de 1000 linhas.
