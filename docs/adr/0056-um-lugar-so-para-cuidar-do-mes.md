# 0056 — Um lugar só para cuidar do mês

Status: aceito (2026-12-25). O Jhonatan aprovou juntar as três telas num lugar só.

## Contexto
Contas a pagar, Orçamento e Te devem apareciam nos atalhos do Início e de novo numa lista no meio dos Painéis. Dois caminhos iguais confundem: quem usa o app pela primeira vez não sabe se são a mesma coisa. E a lista de tarefas cortava ao meio uma tela que serve para entender o mês.

## Decisão
- **Contas a pagar, Orçamento e Te devem ficam juntos nos atalhos do Início.** São os três primeiros da fileira e cabem inteiros, sem empurrar para o lado, a partir de 360 dp de largura: abaixo de 400 dp as pílulas têm menos folga. Com a letra do celular aumentada, a fileira rola.
- **Os Painéis ficam para entender o mês.** A lista de lá vira "Rever o mês", com Sua semana, Fechamento e Sair das dívidas.
- **Caminhos que dependem do momento continuam:** a conta vencida no Início, o aviso do vigia, a busca e o atalho no ícone do app abrem a tela certa.
- As telas não mudam por dentro, nem os endereços: aviso já marcado no celular continua abrindo.

## Consequências
- "Contas" passa a ser o quarto atalho. Ela também tem entrada no cartão das contas, no próprio Início.
- Sua semana e Fechamento seguem nos dois lugares: são leitura do mês e também têm hora de fazer.

## Alternativas
- **Uma tela nova com as três em abas:** mais um toque para chegar em cada uma, e muda o desenho aprovado.
- **Deixar as três só nos Painéis:** esconderia a conta a pagar de quem abre o app no dia a dia.
