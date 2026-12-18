# 0035 — Dados dos painéis e da retrospectiva

Status: proposto (2026-12-17). Rodada 3 do plano dos painéis (fatia 20a, dados). As decisões de produto vêm da seção 5 do plano, aprovado pelo Jhonatan; este ADR registra como viraram código.

## Contexto
A rodada 1 deixou os contratos: `InsightsInput`, o catálogo de gráficos e as assinaturas das funções, que ainda respondiam "não implementado". Faltava calcular de verdade, carregar o histórico no app e conferir os números contra a produção. Tudo roda no aparelho, pelo core, sem migration e sem dependência nova.

## Decisão

### Onde e como calcula
- As funções ficam em `packages/core/src/insights/` (`panels.ts`, `wrapped.ts`, com as peças comuns em `derive.ts` e `context.ts`). São puras: recebem o `InsightsInput` e devolvem centavos inteiros, percentuais em décimos inteiros e datas locais.
- Gasto e receita saem do `toFlows` (ADR 0016): transferência e pagamento de fatura nunca entram; o tipo vem da categoria, ou do sinal quando não há categoria; reembolso e estorno abatem como no ADR 0016. Gasto no cartão conta na data da compra.
- O contexto (`contextOf`) é calculado uma vez por entrada e guardado num `WeakMap`: fluxos, gastos e receitas por mês, chave de regra e de série por descrição e dia da semana por data. As regras de texto (tarifa, estorno, série) guardam o resultado por descrição, porque a mesma descrição se repete muito.

### Regras de cada número
- **Salário:** só as categorias em `settings.salaryCategoryIds` (padrão: a categoria "Salário").
- **Fixo:** lançamento de série recorrente confirmada ou da categoria "Assinaturas"; o resto é variável.
- **Gastinho:** gasto de até `settings.smallExpenseMaxCents` (padrão R$ 20,00).
- **Se tivesse guardado:** cada gasto do hábito rende juros compostos ao dia, `valor × (1 + taxa)^(dias/365)`, com a taxa de `settings.savingsYearlyRateBasisPoints` (padrão 1450, ou 14,50% a.a.), arredondado no fim.
- **Juros e tarifas:** categoria "Juros e tarifas" mais as palavras da descrição (IOF, juros, multa, anuidade, encargos, tarifa, e taxa, cesta ou pacote seguidos de manutenção e afins), tirando as palavras de ruído do começo. Estorno ou devolução dessas palavras abate.
- **Recordes:** empate fica com o mais antigo. Um recorde é "recente" quando aconteceu nos últimos 7 dias.
- **Projeção do mês:** gasto até hoje mais o maior entre o que já está lançado para depois de hoje e o que falta do mês no ritmo médio dos meses anteriores (média × dias que faltam ÷ dias do mês). Sem meses anteriores, usa o ritmo do próprio mês.
- **Saldo dos bancos:** abertura mais os lançamentos até hoje; o que está agendado para depois ainda não saiu da conta.
- **Fatura e limite:** a fatura leva o nome do mês do vencimento (o cartão fecha dia 25 e vence dia 1, então a que fecha em 25/12 é a de janeiro). A fatura aberta soma só os lançamentos gravados dentro do período dela. O limite usado é a dívida do cartão (saldo inicial mais tudo lançado) mais as parcelas projetadas em faturas que ainda não fecharam.
- **Parcelas futuras:** parcela gravada com data depois de hoje, mais parcela que falta num grupo incompleto, projetada a partir da última gravada (mesmo dia, mês seguinte, ajustado ao fim do mês e, se preciso, puxado para dentro do período da fatura em que a parcela cai, para a data e a fatura nunca discordarem) e contada se a data projetada for depois de hoje. Entra no mês da fatura em que cai. Assim uma parcela que ainda vai cair na fatura aberta conta, e uma que já devia ter caído e não foi lançada fica de fora.
- **Conquistas (8, ids fixos):** só contam meses fechados com algum lançamento, porque mês sem uso do app não é mês sem gasto. Mês no azul (receita maior que gasto); abaixo da média (gasto menor que a média dos meses anteriores); semana sem variável (7 dias seguidos sem gasto variável); mês sem juros (depois do primeiro mês, nenhum juro ou tarifa); salário durou (o gasto entre um salário e o seguinte ficou abaixo dele); menos gastinhos (menos gastinhos que no mês anterior); sem parcela nova (depois do primeiro mês, nenhuma compra parcelada começou); um ano de Fin4n (12 meses desde o primeiro lançamento). Cada uma guarda a data em que liberou pela primeira vez e o progresso.

### Carga no app
- O app lê o histórico inteiro de lançamentos com `listInsightRows` (só as colunas que os cálculos usam: id, conta, categoria, valor, data, descrições, status, transferência, parcela e etiquetas), em páginas, ordenado por data e id. Lê também os reembolsos e resolve as séries recorrentes.
- O histórico fica num cache por sessão do livro-caixa, por 2 minutos. Erro, ou leitura que explode, não fica em cache. Toda gravação feita no aparelho passa por um contador (`ledgerWrites.ts`, que embrulha o gateway e conta como gravação todo método que não começa com list, get, count, first, hash ou interpret) e o número entra na chave do cache: lançou no app, a próxima abertura dos painéis lê de novo. Gravação feita fora do app (bot, conector) aparece depois dos 2 minutos.
- Os ajustes (salário, taxa do "se tivesse guardado", limite do gastinho) ficam no `localStorage` do aparelho, na chave `financas:paineis-ajustes`, mesclados campo a campo com os padrões. Categoria que não existe mais é descartada; valor fora da faixa volta ao padrão; lista vazia salva de propósito fica vazia. Quem mostra os painéis assina a chave e recalcula na hora quando um ajuste muda. Não vão para o banco, então não precisam de migration nem de política nova.

### Desempenho
Teste com 20.000 linhas sintéticas rodando todas as funções juntas, mediana de 3 voltas: entre 128 e 171 ms no ambiente da rodada, abaixo do teto de 300 ms.

## Auditoria
Doze métricas de outubro, novembro e 1 a 17 de dezembro de 2026 foram calculadas em SQL, sem o core, direto na produção (só leitura), e comparadas com o core rodando sobre as mesmas linhas exportadas para fora do repositório. Bateram no centavo. Os dados sujos foram só contados, não corrigidos (seção 5 do plano). Os agregados estão na descrição do PR.

## Consequências
- Os números refletem o que está no banco. Pagamento de fatura lançado como gasto, saldo inicial do cartão e parcelas não lançadas aparecem nos painéis como estão, até o Jhonatan decidir a limpeza.
- Ajuste feito num aparelho não aparece no outro.
- O histórico inteiro vai para o aparelho. Com o volume atual isso é leve; se crescer muito, a carga pode passar a ser por período.
