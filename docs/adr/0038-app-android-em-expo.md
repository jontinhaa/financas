# 0038 — App Android em Expo, com o código dividido com o site

Status: proposto (2026-12-24). O pedido e as dependências novas foram aprovados pelo Jhonatan em 2026-12-24.

## Contexto
O Fin4n é um PWA. O Jhonatan quer um app de verdade no Android, instalado por APK, com o visual da Apple e vidro. O site continua no ar até o app fazer tudo o que ele faz. As telas do site já falavam só com as portas `AuthGateway` e `LedgerGateway`, então dá para trocar a interface sem reescrever regra nem acesso a dados.

## Decisão
- **`apps/mobile`**: Expo SDK 58, React Native 0.88, expo-router. Uma base só; o foco e os testes são no Android.
- **`packages/app-data`** (`@financas/app-data`): portas, adaptadores do Supabase, domínio das telas e hooks de sessão saíram de `apps/web/src/features` para cá, sem mudar comportamento. Site e app importam daqui. O ESLint barra `window`, `document` e afins neste pacote. Os adaptadores falsos dos testes ficam em `testing/`, e a demonstração do APK de teste usa os mesmos.
- **O que é do aparelho entra por fora**: `AuthProvider` recebe `device` (saída por inatividade, limpeza local). Cada app traz o seu.
- **Regra de cálculo nova continua no core**: fechamento previsto do mês (`monthOutlook`), próximos dias (`upcoming`) e o que mudou (`Dashboard.changes`).
- **Uma cópia do React no app.** O React Native 0.88 pede React 19.3.0 e o site usa 19.3.1. O Metro e o Jest do app apontam qualquer `react` para a cópia de `apps/mobile`.
- **Duas variantes** que convivem no aparelho: teste (`com.korakitech.fin4n.dev`, "Fin4n teste", com a demonstração) e definitiva (`com.korakitech.fin4n`). O identificador definitivo não muda depois do primeiro uso, então se confirma antes.
- **APK pelo GitHub Actions** (`.github/workflows/apk.yml`), sem conta no Expo. Roda só quando `apps/mobile/apk-teste.json` muda, porque cada rodada gasta cerca de 40 minutos da cota. Em seguida o `fotos.yml` abre o app em dois emuladores com Android 15, na demonstração, e cada um fotografa metade das telas. O último APK e as fotos ficam em `refs/saidas/apk-teste`, uma referência fora das branches, sempre com um commit só.
- **Chave de assinatura**: o APK de teste usa a chave de depuração do modelo do Expo, que é pública e por isso não serve para o definitivo. A chave definitiva é gerada e guardada pelo dono; nunca entra no repositório (`.gitignore` barra `*.jks`, `*.keystore` e `*.p12`).
- **Endereço e chave pública do Supabase** entram no APK pelas Variables do repositório (`FIN4N_SUPABASE_URL`, `FIN4N_SUPABASE_PUBLISHABLE_KEY`, `FIN4N_WEB_URL`). São os mesmos valores que o site entrega ao navegador. O app recusa partir com a chave de serviço. Sem as variáveis, o APK só abre a demonstração.

## Consequências
- Mudança em `packages/app-data` pode quebrar os dois; o CI roda os testes dos dois.
- A instalação de dependências do CI e da Vercel fica maior, porque o React Native entra no mesmo lockfile. O pacote do site não muda.
- Enquanto a função existir só no site, o app diz isso no lugar em que a pessoa a procura.
- O saldo passou a ir até hoje no site, no app e no MCP. O `/saldo` do Telegram usa a função `bot_balance_rows` do banco e ainda soma lançamento futuro: precisa de migration, na etapa das migrations.

## Alternativas
- **Empacotar o PWA (TWA ou Capacitor)**: rápido, mas sem vidro nativo, sem transição nativa e com cara de site.
- **EAS Build**: pede conta no Expo e tem fila no plano grátis. Fica como plano B.
