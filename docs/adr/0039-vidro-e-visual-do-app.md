# 0039 — Visual do app de celular: vidro só no que flutua

Status: aceito (2026-12-24). O Jhonatan aprovou o protótipo.

## Contexto
O app segue o tema Noite (ADR 0033) e a marca (ADR 0034), com a organização dos apps de iPhone. O `expo-glass-effect` só faz vidro no iOS 26; no Android ele vira uma caixa comum.

## Decisão
- **Uma peça de vidro só**, `Glass`, sempre dentro de uma `GlassScene`:
  - iOS 26: vidro do sistema (`expo-glass-effect`);
  - Android 12 ou mais novo: desfoque do `expo-blur` sobre o conteúdo da tela, com tinta, borda de luz e brilho interno;
  - Android 11 ou mais antigo, ou vidro desligado nos Ajustes: a mesma forma, quase opaca.
- **Vidro só no que flutua**: abas, barra do Financin, botões do topo e folhas. Número, lista e gráfico ficam sempre em fundo sólido. No pior caso, branco por trás, o texto sobre o vidro fica em 5,2:1.
- **Cada bloco abre com a resposta em uma frase**, e o gráfico vem depois. Um gráfico por assunto, sem legenda solta.
- **Fonte Inter e Inter Display** (OFL). A San Francisco só pode ser usada em aparelho da Apple. Escala 34, 22, 17, 15 e 13.
- **Doca**: quatro abas (Início, Lançamentos, Planos, Painéis), a barra do Financin e o botão de lançar. Rolando para baixo, ela vira uma linha só.
- **Desejo é um desenho de um traço**, da família do "4 que vira n", que se preenche conforme a pessoa guarda.
- **Movimento** curto, interrompido pelo dedo, e desligado quando o aparelho pede movimento reduzido.
- Tokens em `apps/mobile/src/theme/tokens.ts`. Alvo de toque de 48 dp.

## Consequências
- Desfoque custa bateria e quadros por segundo em aparelho fraco; por isso ele fica em poucas peças e tem botão para desligar.
- `docs/design.md` vale para o site e para o app; o que é só do app está numa seção própria.
