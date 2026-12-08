# 0015 — Cartão de crédito: fatura, parcelas e pagamento como transferência

Status: aceito (2026-12-08)

## Contexto
A fatia 5 faz o cartão virar uma conta de verdade. Cada compra precisa cair na fatura certa, as parcelas precisam ocupar as faturas futuras e o limite, e pagar a fatura não pode contar como gasto de novo (a compra já contou). Ficaram quatro decisões de produto (aprovadas pelo Jhonatan em 2026-12-08) e algumas de modelo de dados.

## Decisão

### As quatro decisões de produto
1. **Parcelas viram N lançamentos já criados**, um por fatura. Assim aparecem nas faturas futuras, no mês de cada uma e no limite, sem conta especial. O centavo que sobra fica na 1ª parcela (ADR 0005, `splitInstallments`).
2. **Pagar a fatura é uma transferência**: sai da conta corrente e entra no cartão, as duas pernas ligadas por `transfer_id`. Transferência fica fora de entradas e saídas do mês (`summarizeLedger` no core), mas move os saldos.
3. **Compra no dia do fechamento vai para a fatura seguinte.** Fechamento em 29, 30 ou 31 cai no último dia dos meses mais curtos; o vencimento também.
4. **Importar fatura em OFX agora**; CSV de cartão só quando houver um arquivo real de exemplo (pendência do `produto.md`).

### A fatura não é guardada
O core calcula tudo a partir das datas e da configuração do cartão (`packages/core/src/card/`):
- **Mês da fatura = mês do vencimento** ("fatura de março vence 10/03"), como as pessoas falam. Se o dia do vencimento é maior que o do fechamento, os dois caem no mesmo mês; senão, o vencimento é no mês seguinte.
- **Período** da fatura: do fechamento anterior (inclusive) até o fechamento dela (exclusive).
- **Pagamentos** (transferências que entram no cartão) quitam as faturas da mais antiga para a mais nova. Saldo inicial negativo do cartão é dívida anterior e é quitado primeiro. No formulário, o campo do cartão é "Fatura em aberto antes do app" e é gravado sempre como dívida, com ou sem o sinal de menos (o teclado numérico do iPhone nem tem a tecla).
- **Situação**: futura, aberta, fechada, paga ou vencida, conforme a data de hoje em Belém.
- **Limite disponível** = limite − o que está devido no cartão (saldo negativo), com as parcelas futuras incluídas, porque já existem como lançamentos.

### Modelo de dados (ajustes ao plano)
- **Configuração do cartão em colunas de `accounts`** (`card_closing_day`, `card_due_day`, `card_limit_cents`), em vez da tabela `card_settings` do plano. Um `check` exige dia de fechamento e vencimento em conta `credit_card` e proíbe nas outras. A RLS, os grants por coluna e o export já existentes cobrem as colunas, sem tabela nova.
- **Parcelas agrupadas por coluna**, sem a tabela `installment_plans` do plano: `installment_group_id`, `installment_number` e `installment_count` em `transactions`. A RPC `create_installment_purchase` grava todas de uma vez e confere a quantidade (2 a 48) e o sinal. Excluir o parcelamento é excluir as linhas do grupo. Cada parcela continua editável sozinha: o banco pode cobrar diferente (IOF, estorno parcial).
- **A data de cada parcela é escolhida pelo core** (`installmentSchedule`): o mesmo dia da compra nos meses seguintes, ajustado para dentro do período da fatura certa. Sem o ajuste, compra no dia 30 com fechamento no 31 pularia fevereiro.
- **Transferência com duas pernas**: `create_transfer` grava as duas na mesma transação. Um *constraint trigger* adiado confere no fim da transação que cada `transfer_id` tem exatamente duas pernas, em contas diferentes, que somam zero, sem categoria e sem parcela. Excluir uma perna exclui a outra (trigger depois do delete, `security definer` porque a exclusão da conta apaga em cascata com o papel do Auth; ele só toca linhas do mesmo `user_id`). Editar o valor de uma perna sozinha é recusado; a tela de uma transferência só mostra os dados e o botão de excluir.
- **"É o mesmo" com uma perna de transferência**: o importado herda o `transfer_id` do manual e fica sem categoria. Assim, pagar pelo app e depois importar o extrato da conta corrente não duplica o pagamento.
- `export_my_data` passa ao `format_version` 3: as colunas novas entram nos lançamentos e nas contas.

### Importação de fatura
`prepareImport` passa a aceitar o OFX de cartão e diz que tipo de extrato leu. A tela só oferece conta cartão para fatura e conta comum para extrato. O banco aceita conta cartão só com formato `ofx`. Na fatura, compra vem negativa e pagamento positivo, a mesma convenção dos lançamentos. O pagamento que vier na fatura e já tiver sido lançado pelo "Pagar fatura" aparece na revisão como "É o mesmo".

Se o pagamento veio na fatura sem ter sido lançado antes (a primeira importação do histórico, por exemplo), a revisão oferece **"É pagamento da fatura"**: a pessoa escolhe de que conta saiu, e a RPC `mark_card_payment` transforma o importado na perna de entrada de uma transferência e cria a perna de saída (manual) na conta escolhida. Sem isso, a entrada ficaria como crédito na fatura da data dela, e a fatura que ela pagou continuaria "vencida". Quando o extrato da conta corrente for importado, a saída casa com essa perna pelo "É o mesmo". Uma entrada no cartão confirmada do jeito comum continua valendo como estorno.

## Alternativas consideradas
- **Guardar a fatura (tabela `statements`)**: congela o histórico se o fechamento mudar, mas duplica o que as datas já dizem e precisa de rotina para abrir e fechar faturas.
- **Uma linha só para o parcelado, com as parcelas calculadas na hora**: menos linhas, mas a fatura futura, o limite e o mês de cada parcela precisariam de conta especial em todo lugar.
- **Pagamento como gasto de categoria "Fatura"**: simples, mas conta a despesa duas vezes (a compra e o pagamento).
- **Tabelas `card_settings` e `installment_plans`**: separam melhor os conceitos, mas pedem mais duas tabelas com RLS, grants, testes e export, sem ganho para quem usa.

## Consequências
- Mudar o dia de fechamento muda a fatura das compras antigas também, porque a fatura é calculada. A tela de edição do cartão avisa isso.
- Parcelas importadas pelo OFX ficam na fatura pela data que o banco escreveu. Se o banco datar a parcela 3/10 com a data da compra original, ela cai numa fatura antiga. É preciso conferir com um arquivo real antes de confiar.
- Transferência entre contas comuns (corrente → poupança) já é possível no banco, mas a tela desta fatia só cria o pagamento de fatura.
- Antecipação de parcelas, juros, IOF, anuidade e cartão adicional ficam fora.
