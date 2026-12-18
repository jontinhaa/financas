# 0033 — Tema "Noite": o app passa a ser escuro sempre

Status: proposto (2026-12-17). Pedido do Jhonatan: interface preta, com cara de app da Apple, no estilo dos painéis do Supabase, da Vercel e da Cloudflare.

## Contexto
O app nasceu com a identidade "Igarapé": fundo creme e verde-escuro no claro, verde-acinzentado no escuro, seguindo o tema do sistema (`prefers-color-scheme`). Os tokens já moravam todos em `apps/web/src/index.css` e as telas usam só as classes geradas deles, então trocar o visual é trocar tokens e alguns componentes, sem mexer em regra, dado ou fluxo.

As próximas fatias (painel de consultas, retrospectiva no estilo Wrapped e a lupa) vão criar muitas telas novas. Elas precisam de uma base visual pronta para reaproveitar.

## Decisão
- **Escuro sempre.** O app deixa de seguir o tema do sistema: `color-scheme: dark`, um conjunto só de tokens, `theme-color` e o manifest em preto. A paleta clara do Igarapé fica no histórico do git; voltar com um seletor de tema é trocar o `:root` por `[data-theme]` e repor os valores.
- **Fundo preto puro (#000)** e superfícies em camadas, cada uma um pouco mais clara: `background` → `card` → `muted` → `secondary`. Profundidade vem da camada e de borda fina, não de sombra (sombra some no preto). Sombra fica só no que flutua (botão "Lançar" no celular, Financin, aviso de atualização).
- **Uma cor de destaque só:** azul (`--link`, `--ring`) para link e foco. O botão principal é claro sobre o preto (`--primary` quase branco, texto preto), como na Vercel e na Apple. Verde e vermelho continuam reservados para entrada e saída de dinheiro; amarelo para aviso.
- **Tokens novos:** `--link` (texto de link), `--border-strong` (contorno de botão e de painel que flutua), `--secondary-hover`, `--radius-2xl`, `--ease-out` e a duração padrão de transição (160 ms). Raio base sobe de 10 px para 12 px; cartões em 20 px.
- **Cabeçalho e barra de navegação de vidro fosco** (fundo preto translúcido com `backdrop-blur`), cabeçalho fixo no topo. O vidro do cabeçalho fica num elemento à parte, porque `backdrop-filter` no próprio header prenderia os filhos `position: fixed` (navegação e "Lançar" no celular).
- **Campos com fundo preto e contorno `--input`** com 3:1 contra o cartão (WCAG 1.4.11); no foco, a borda fica azul além do contorno de foco.
- **Botão de perigo** é vermelho com texto preto: branco no vermelho não passa no AA.
- **Movimento:** transições curtas, botão encolhe 2% ao tocar (só com `motion-safe`) e uma regra global zera transição e animação para quem pede menos movimento no sistema.
- **Título de página** sobe para `text-3xl font-bold`, no jeito dos títulos grandes do iOS.
- **Fonte:** continua a Inter (já vem do `@fontsource-variable/inter`), sem dependência nova.

Guia curto da direção, com a tabela de contraste: `docs/design.md`.

## Consequências
- Toda combinação de texto e fundo da paleta passa no WCAG AA (tabela no guia). Foco visível em azul com 8:1 no fundo.
- Nenhuma regra do `packages/core`, consulta ao Supabase, login, 2FA, RLS ou bot mudou.
- O ícone do PWA continua o da marca (fundo verde). Trocar o ícone é decisão à parte.
- Quem usa o app no sol forte perde o modo claro. Se fizer falta, o caminho de volta está descrito acima.

## Alternativas descartadas
- **Manter claro e escuro seguindo o sistema:** o pedido é a cara escura; manter dois temas dobra o trabalho de cada tela nova das próximas fatias.
- **Azul como botão principal (estilo iOS):** texto branco no azul do iOS fica em 3,6:1, abaixo do AA para texto de 14 px.
- **Fonte do sistema (SF Pro no iPhone):** daria a cara da Apple só no iPhone e deixaria números e larguras diferentes entre aparelhos; a Inter já é parecida e igual em todo lugar.
