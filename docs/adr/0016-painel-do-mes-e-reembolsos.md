# 0016 — Painel do mês, orçamento e reembolsos

Status: aceito (2026-12-08). O que ainda deve sair na previsão do saldo mudou no ADR 0055.

## Contexto
A fatia 6 é grande demais para uma sessão e foi dividida em duas: **6a**, o painel do mês (este ADR), e **6b**, os vigias automáticos e os personagens (ADR 0009, com a agenda num ADR próprio). O painel junta o que o `produto.md` pede para o MVP: linha de ritmo, orçamento flexível com alerta em 80%, previsão do saldo do fim do mês, comparativo por categoria, receitas por origem e reembolsos a receber. Três decisões vieram do Jhonatan em 2026-12-08: dividir a fatia, usar o Recharts nos gráficos e somar na previsão a receita média que ainda não entrou.

## Decisão

### O que conta como gasto e como receita
Tudo sai de uma função do core (`toFlows`, em `packages/core/src/dashboard/`):
- **Transferência não conta** (pagar a fatura, passar dinheiro entre contas), como já era no ADR 0015.
- **O tipo vem da categoria**; sem categoria, do sinal. Entrada numa categoria de gasto é **estorno** e diminui o gasto, em vez de virar receita.
- **Gasto no cartão conta na data da compra** (regime de competência). A fatura entra só na previsão do saldo.
- Os totais do painel podem diferir do resumo da tela de Lançamentos, que segue só o sinal e não desconta reembolsos. O painel explica isso numa linha.

### Médias: os 3 meses anteriores
Linha de ritmo, comparativo e previsão comparam com a média dos **3 meses antes do mês mostrado**, sem os meses anteriores ao primeiro lançamento da pessoa: um mês vazio por não usar o app ainda não é um mês sem gasto. O primeiro mês pode estar incompleto (começou a usar no dia 20) e puxa a média para baixo. É aceito, porque some sozinho depois de 3 meses. Média em centavos inteiros, arredondada para o centavo mais próximo.

### Linha de ritmo
Gasto acumulado dia a dia, ao lado do acumulado médio dos meses anteriores no mesmo dia. Num mês anterior mais curto, o último dia dele vale para os dias que faltam. O gráfico é decorativo (`aria-hidden`), e uma frase diz os mesmos números.

### Orçamento flexível
- **O teto vale do mês em que foi definido em diante, até mudar.** Não precisa copiar o orçamento todo mês. Teto zero tira o teto dali em diante. A tabela `budgets` (mês + categoria + valor) continua pronta para o modo base zero (ADR 0008).
- O gasto da subcategoria conta também no teto da categoria de cima.
- Aviso em **80%** e em **100%** (`budgetProgress`), com percentual arredondado para baixo: 79,9% ainda não avisa.
- A gravação passa pela função `set_budget` (security invoker): pela API, o upsert esbarraria no grant de colunas, que só libera `planned_cents` no UPDATE. A função confere se a categoria é de gasto e da pessoa.

### Previsão do saldo do fim do mês
Só no mês corrente, e só para as contas que não são cartão:

```
saldo de hoje
− o que falta pagar das faturas que vencem até o fim do mês (as vencidas incluídas)
− o gasto fora do cartão que ainda deve vir
+ a receita que ainda deve entrar
```

"Ainda deve vir" é o que falta para o mês chegar à média dos meses anteriores, nunca negativo. Assim, o aluguel já pago no dia 2 não é contado de novo, e o salário que cai no fim do mês entra na conta. O gasto e o estorno no cartão ficam de fora porque chegam ao saldo pela fatura. Sem histórico, a previsão é só o saldo menos as faturas. A tela mostra cada parcela da conta.

### Reembolsos ("Fulano me deve R$ 40")
- **Tabela própria `reimbursements`**, ligada ao gasto de origem (FK composta com `user_id`, apaga junto com o gasto). Um gasto pode ter vários reembolsos (dividir a conta entre amigos).
- A parte reembolsável **não conta como gasto** desde o registro, mesmo antes de a pessoa pagar.
- A baixa é feita por uma **entrada já lançada** (o Pix que chegou), que deixa de contar como receita na parte que quitou, ou **fora do app** (dinheiro na mão), só com a data.
- Conferências no banco por *constraint trigger* adiado: a soma dos reembolsos não passa do gasto, que é uma saída comum; o que uma entrada quita não passa do valor dela, que é uma entrada comum. Valem também quando o lançamento muda de valor depois. A data da baixa acompanha a da entrada. Apagar a entrada reabre o reembolso.
- O nome de quem deve é dado de terceiro: fica só no banco da pessoa, nunca vai para a IA (regra 5), e a política de privacidade pede só um apelido ou o primeiro nome. `export_my_data` passa ao `format_version` 4 com os reembolsos.

### Gráficos com Recharts
Dependência nova aprovada pelo Jhonatan (2026-12-08), em vez de SVG próprio. Entra só no componente do gráfico, carregado sob demanda (`lazy`), para não pesar na abertura do app. As cores são os tokens do design system (`var(--primary)` etc.).

## Consequências
- Tudo é calculado no navegador a partir dos lançamentos de até 4 meses, dos tetos e dos reembolsos. Para uso pessoal, o volume é pequeno. Se um dia pesar, o mesmo core roda numa Edge Function.
- Os vigias da 6b reaproveitam as mesmas funções (`toFlows`, `budgetProgress`, `categoryComparison`): o alerta de 80% do teto e o painel não podem divergir.
- O resumo da tela de Lançamentos continua só pelo sinal. Unificar com o painel fica para quando houver motivo.
