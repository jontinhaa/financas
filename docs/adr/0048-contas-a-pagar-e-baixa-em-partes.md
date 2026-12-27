# ADR 0048: Contas a pagar com vencimento e reembolso recebido em partes

- **Status:** aceita
- **Data:** 2026-12-25
- **Fatia:** 22 (app Android, etapa E)
- **Completa:** ADR 0016, 0027, 0028 e 0044

## Contexto

O app só conhecia a conta que já se repetiu no extrato. Conta nova, conta paga em dinheiro e
conta de valor variável ficavam de fora do que vem aí, e uma conta confirmada sumia quando
falhava um mês (falha J do inventário). O reembolso só aceitava o valor inteiro, e a tela
deixava o salário já escolhido como se fosse o pagamento (falha K).

## Decisão

1. **Duas tabelas**: `bills` (o compromisso) e `bill_payments` (o que a pessoa disse de um
   vencimento: paguei, ou neste mês não tem). Os vencimentos são calculados pelo core
   (`billDues`), nunca gravados.
2. **A cobrança do extrato paga sozinha** a conta ligada a ela, se cair até 10 dias antes ou
   depois do vencimento. A ligação é o mesmo hash das séries (ADR 0027), sem o nome de quem
   recebe. O nome da conta é o que a pessoa escreve.
3. **O app aprende a ligação** quando a pessoa aponta qual lançamento importado pagou a conta.
4. **Conta cadastrada substitui a série achada** no que vem aí e no livre por dia, para não
   contar duas vezes. Conta que cai no cartão chega pela fatura. Nos painéis, a conta que se
   repete e já foi paga por um lançamento conta como gasto fixo, como a confirmada (ADR 0035), e
   gasto fixo não disputa a maior compra.
5. **Atraso de mais de 31 dias sai da lista** e do livre por dia.
6. **Valor variável** usa a mediana dos últimos três pagamentos e aparece como estimado.
7. **Baixa de uma parte**: a função `receive_reimbursement_part` separa o que veio (quitado) do
   que falta (em aberto), na mesma transação. Ela confere o valor que a pessoa via, então
   repetir o pedido não desconta duas vezes. Nenhuma entrada vem escolhida; a que tem o nome de
   quem deve aparece primeiro.
8. **Servidor sem a migration**: a tela mostra as faturas e o que se repete, e avisa que o
   cadastro ainda não funciona.

## Consequências

- Apagar o lançamento que pagou reabre o vencimento.
- O lembrete do vencimento é da etapa seguinte (notificações no aparelho).
- A exportação passa à versão 13, com as contas e os pagamentos.
