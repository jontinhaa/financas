# 0053 — Uma conta só para cada pergunta

Status: proposto (2026-12-25). A fórmula da previsão e o aviso da fatura no livre por dia mudaram no ADR 0055.

## Contexto
Duas telas respondiam a mesma pergunta por contas diferentes: o gráfico do Início e os Painéis previam o fim do mês com fórmulas próprias. E o aviso de um vigia guardava o valor do dia em que saiu: se um gasto fosse corrigido depois, a tela mostrava um número que o Orçamento já não tinha. Num app de dinheiro, dois números para a mesma coisa tiram a confiança nos dois.

## Decisão
- **Previsão do gasto do mês:** uma conta só, `monthOutlook`: o que já saiu, mais o que costuma sair daqui até o fim do mês. Se o que já está marcado para os próximos dias for maior do que o costume, vale o marcado. Início, Painéis e site usam essa. Sem meses anteriores para comparar, os Painéis continuam no ritmo do próprio mês, e o Início não prevê.
- **Aviso de vigia é conferido ao abrir** (`alertStanding`): teto, foco, cobrança repetida, gasto fora do normal, tarifa e compra adiada são recalculados com os lançamentos de agora. Se ainda vale, o texto sai com os números de hoje. Se deixou de valer, o cartão diz por quê, sai do Início e perde a marca de novo. O que está gravado não muda, e o Telegram já enviado também não.
- **O que fica de fora é dito.** O livre por dia vai até a véspera da próxima entrada; se uma fatura vence nos sete dias seguintes, o cartão diz o valor, o dia e que ela sai da entrada. O "por dia" do Orçamento diz que é só do que tem teto. "Para usar" nunca inclui a poupança, que aparece ao lado como guardado. A exceção é quem só tem poupança: aí ela é o dinheiro do dia, em todas as telas.
- **Média vai com o período.** O Orçamento olha os três meses antes deste; o Fechamento, os três antes do que fechou. São perguntas diferentes, então o texto diz os meses ("média de set. a nov.").
- **Teto sugerido no Fechamento** nunca fica abaixo do que o mês novo já gastou.
- **Teste que compara as telas** (`umaConta.test.ts`): gasto, previsão, categorias, tetos, avisos, saldo, fatura, limite e contas a pagar, pelos carregadores de cada tela, em nove datas. Tela nova que responda a uma dessas perguntas entra nele.

## Consequências
- Abrir os avisos lê também os lançamentos dos meses citados. Sem aviso novo, o Início continua só contando.
- A demonstração gera os avisos com os vigias de verdade, sobre os lançamentos inventados dela.
- A previsão do saldo das contas (ADR 0016) segue separada: ela responde quanto fica nas contas, com o guardado, e a tela diz isso.

## Alternativas
- **Atualizar o aviso gravado quando o lançamento muda:** mais um gatilho no banco, e a frase que já foi para o Telegram ficaria diferente da guardada.
