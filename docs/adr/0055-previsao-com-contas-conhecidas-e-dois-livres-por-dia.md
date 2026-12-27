# 0055 — Previsão com as contas conhecidas, e dois "livre por dia"

Status: proposto (2026-12-25). Muda a conta da previsão dos ADR 0016 e 0053 e a folga à vista do ADR 0026.

## Contexto
Refazendo as contas na calculadora de uma tela para outra, várias não fechavam:

- a previsão do mês saía **menor** do que o já gasto mais as contas que o próprio app listava em aberto. A regra comparava o marcado com o costume e ficava com o maior, e a conta em aberto nem entrava. O erro caía para o lado perigoso;
- o "livre por dia" deixava de fora a fatura que vence logo depois da entrada e avisava em letra pequena, enquanto os Planos descontavam essa mesma dívida;
- os Planos descontavam o que ainda sai no mês sem dizer, e a folga de "E se eu comprar?" usava a média, não a previsão;
- porcentagens eram arredondadas duas vezes e somavam 102%.

## Decisão
- **Previsão = gasto + já lançado para a frente + contas em aberto + ritmo do que varia.** As contas em aberto saem de onde a tela Contas a pagar lê (`loadCommitments`), com as que caem no cartão. Nunca dá menos que o gasto mais o que falta sair.
- **Nada conta duas vezes.** A conta conhecida sai do ritmo dos meses anteriores (`committedRowIds`): um lançamento por mês de cada conta, o de valor mais perto, mais os que a pessoa ligou a uma conta e as parcelas da segunda em diante. A linha "sua média" do gráfico continua com tudo.
- **A mesma previsão em todo lugar:** gráfico do Início, Painéis (app e site), previsão do saldo, resto do mês nos Planos e compra à vista neste mês. As folhas mostram as parcelas.
- **Livre por dia com dois valores** quando uma fatura vence nos sete dias depois da próxima entrada: guardando a fatura e deixando para a entrada, com o mesmo destaque. Vale no Início, no Financin, no widget (em reais inteiros, para caber) e em "E se eu comprar?". `FREE_KINDS`, em `freeMoney.ts`, diz quais aparecem: tirar um dali muda todas as telas.
- **Média e mês típico são coisas diferentes, e o texto diz qual é.** Painéis e Início: média dos últimos 3 meses, que acompanha o mês que corre. Planos: o valor do meio dos últimos 6, porque um mês fora da curva não deve mudar a data de uma compra grande. Os dois saem sempre com os meses.
- **"De onde vem essa conta"** também nos Planos, na reserva, no mês típico e na folga da compra, com cada desconto nomeado.
- **Porcentagem arredondada uma vez** (`shares.ts`): fatias somam 100 pelos maiores restos; progresso só mostra 100% quando chegou.
- **Uma reserva só.** Os Planos mostram quanto protegem e em que conta de poupança está. A meta chamada "Reserva de emergência" aparece junto dela, não como mais um desejo. O total do topo soma planos e metas.
- **Uma fila para conferir:** avisos do banco, fatura automática e extrato no mesmo lugar e no mesmo número.
- **Conferir saldo com o banco:** a pessoa digita o saldo e o app diz a diferença. Se ela quiser acertar, o app soma a diferença ao saldo de antes do app (`opening_balance_cents`), com Desfazer. Não é gasto nem entrada: gasto, média, previsão, tetos, vigias e Retrospectiva não mudam. A data da conferência fica só no aparelho.
- **Fechamento, depois do dia 15:** o teto sugerido vale para o mês seguinte, com a média e os meses ao lado.
- **Teste que refaz as contas** (`qa/naMao.test.ts`): 60 livros sorteados, em dias diferentes, com as somas que uma pessoa faria entre as telas. Conta nova que apareça em duas telas entra nele.

## Consequências
- O acerto de saldo muda junto os saldos dos dias passados, precisa de internet e não fica no histórico. Se a pessoa achar depois o lançamento que faltava, tem de conferir de novo. A tela diz isso.
- Sem internet há mais de uma hora, a sessão vence e um nome novo fica sem hash. As telas abrem com uma chave que só serve para comparar, e as perguntas que gravariam o hash esperam a rede.
- O Início e os Painéis leem também as contas a pagar e as que se repetem. Há uma leitura só por mudança nos dados.
- Quem tem contas em aberto vê a previsão subir, porque antes ela as ignorava.
- O gasto que costuma cair **antes** de hoje e não veio deixa de ser esperado até o fim do mês, a não ser que seja uma conta conhecida.
- O bot do Telegram simula a compra pela média: ele não lê as contas em aberto. O texto dele diz "pela média".

## Alternativas
- **Lançar um "Ajuste de saldo":** ficaria no histórico, mas entraria como gasto ou receita do mês em toda conta do app.
- **Um tipo de lançamento só para ajuste:** o melhor registro, mas pede migration e uma regra a mais em cada soma, inclusive no bot e no MCP.
- **Descontar a fatura sempre e mostrar um valor só:** mais simples, mas quem paga a fatura com o salário veria um número baixo demais. O dono escolhe depois; a troca é uma linha.
- **Usar a média de 3 meses também nos Planos:** as duas telas dariam o mesmo número, mas um mês com uma compra grande adiaria todos os planos.
