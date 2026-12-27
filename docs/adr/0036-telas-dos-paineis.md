# 0036 — Telas dos painéis e da retrospectiva

Status: proposto (2026-12-17). Rodada 4 do plano dos painéis (fatia 20b, telas). Usa os cálculos do ADR 0035 e o tema Noite do ADR 0033. Sem migration e sem dependência nova.

## Contexto
O core já calcula os 27 painéis e as telas da retrospectiva no aparelho. Faltava mostrar: uma aba que dá para ler no celular, links diretos que a lupa possa abrir e uma retrospectiva no estilo stories que gere uma imagem para guardar ou mandar.

## Decisão

### Aba Painéis (`/paineis`)
- Os 27 cartões ficam em quatro grupos (o mês, saldo e cartão, hábitos, histórico), na ordem do catálogo. Cada cartão é um `Card` com título, o número que importa, um gráfico quando ajuda e uma frase que diz o mesmo em texto.
- Cada cartão tem um limite de erro próprio: um cálculo que explode mostra um aviso só naquele cartão, e o resto da aba segue de pé.
- O período (semana, mês, ano, tudo, intervalo) fica na URL (`?periodo=`), assim o link direto volta ao mesmo lugar. Intervalo inválido mostra o erro no próprio formulário e não muda nada.
- Link direto `?g=<id>`: a aba rola até o cartão, põe o foco no título e destaca o cartão por 1,5 s. Com movimento reduzido, a rolagem é sem animação.
- Os ajustes do ADR 0035 (categorias de salário, taxa do "se tivesse guardado", teto do gastinho) abrem num diálogo da própria aba, com botão de voltar ao padrão.
- Na barra de baixo, Painéis entra no lugar de Categorias (decisão da seção 5 do plano). Categorias continua em `/categorias`, com atalho no topo de Ajustes e um botão em Lançamentos.

### Gráficos
- Recharts, que já estava no projeto e já ia num pedaço separado; o pedaço `charts` só baixa ao abrir a aba.
- Cores novas no `index.css`: oito de categoria (`chart-1` a `chart-8`) e `chart-other`, e uma rampa azul para o calendário de calor (`heat-0` a `heat-4`). Ordem fixa, cor presa à categoria, sem verde nem vermelho, que são de dinheiro entrando e saindo. Contraste e teste de daltonismo em `docs/design.md`.
- Gráfico é `aria-hidden`; a informação vai em texto no cartão. O calendário de calor rola de lado no celular e recebe foco pelo teclado.

### Retrospectiva (`/retrospectiva`)
- Uma página de entrada com o período (mês, ano, tudo, intervalo; o padrão é o ano corrente) e o botão Começar. Sem gasto no período, ela diz isso e não abre.
- As telas abrem num diálogo de tela cheia (Radix), uma de cada vez, com barras de progresso. Passa com toque (um terço da esquerda volta, o resto avança), arrastando para o lado ou pelas setas do teclado; Esc fecha. A posição e o conteúdo de cada tela são lidos pelo leitor de tela numa região viva. Animação de entrada só com `motion-safe`.
- `?tela=<id>` abre direto na tela pedida (link da lupa). O lugar onde mais gastou só aparece depois de tocar em Revelar. É o que levou mais dinheiro, e não o mais visitado; conta fixa fica fora, como na maior compra, porque o aluguel ganharia todo ano.
- A tela de recorde novo aparece uma vez por recorde: ao fechar, a chave do recorde vai para o `localStorage` (`financas:recordes-vistos`, no máximo 20 chaves). Não é dado pessoal, só o tipo e a data do recorde.

### Imagem de resumo
- Gerada no aparelho com `canvas`, 1080 × 1920, com as cores e a fonte lidas dos tokens do tema (o canvas não lê classe do Tailwind, por isso há cores de reserva no código, usadas só se a variável não existir).
- Leva o título, o período, o total e até quatro linhas (mês mais pesado, dia de mais gasto, onde mais gastou, maior compra). Nada de descrição de lançamento além do nome do lugar.
- Onde o navegador deixa compartilhar arquivo, abre o compartilhar do sistema; senão, baixa o PNG. Nada sai do aparelho sem a pessoa escolher.

## Consequências
- O pedaço inicial do app cresceu cerca de 1,1 kB (0,3 kB comprimido). Quase tudo é um módulo que já existia (`useCardEntries`, usado pelo Início) e que o empacotador passou a pôr no pedaço inicial em vez de num pedaço próprio. Quem abre o Início baixa o mesmo total, com uma requisição a menos. Dá para forçar de volta com um grupo no `vite.config.ts`, se valer a pena.
- Quando o catálogo marca tudo como pronto, a lupa (PR #11) deixa de ter tela "em breve" de verdade; os testes dela que contam com isso passam a usar um catálogo de teste.
- Telas logadas com dados reais não foram vistas nesta rodada (sem login no ambiente de desenvolvimento em nuvem); a conferência visual fica para o preview.
