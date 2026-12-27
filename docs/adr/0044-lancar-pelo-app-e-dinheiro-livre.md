# ADR 0044: Lançar pelo app, dinheiro livre por dia e dinheiro entre contas

- **Status:** aceita
- **Data:** 2026-12-25
- **Fatia:** 22 (app Android, etapa C)

## Contexto

O primeiro APK só mostrava. A pessoa precisa lançar em poucos toques, achar o que
lançou, corrigir, e saber três coisas ao abrir: como estou, o que vem aí e o que
faço agora. O inventário também apontou falhas que dobram número: pagamento de
fatura que conta como gasto (C), fatura automática repetida em outro e-mail (LL) e
o "Desfazer importação" que apagaria o cartão inteiro (KK).

## Decisão

### Lançar

- O valor entra pelos centavos, como na maquininha, num teclado do próprio app:
  sem vírgula, não há leitura ambígua. As regras de validação são as do site.
- O app completa conta e categoria com o que a pessoa já fez (`guessCategory`,
  `usualEntries`): só regras, sem IA. A sugestão aparece antes de gravar e muda
  com um toque.
- Um rascunho só (`entryDraft`) para gasto, receita, transferência e parcelado,
  usado pela folha de lançar e, adiante, pelo Financin e pelos avisos do banco.
- Excluir some da tela na hora e vale depois de 6 segundos, para o "Desfazer"
  existir. Fechar o app nesse tempo conclui a exclusão quando ele vai para o
  fundo; se o processo morrer antes, nada foi apagado.

### Livre por dia

`freeMoney` soma, dia a dia, só o que já está marcado ou se repete de verdade
(`upcoming`, agora também com a entrada mensal). O dinheiro livre é o **ponto mais
baixo** do saldo nos próximos 35 dias, menos o separado para planos, dividido pelos
dias até a véspera da próxima entrada; sem entrada à vista, até o fim do mês.

- Conta do tipo poupança fica fora: é reserva, e contá-la faria o número do dia
  parecer folga que não existe. Só com poupança cadastrada, a conta é feita com ela.
- Usar o ponto mais baixo, e não o saldo menos as contas, garante que gastar aquilo
  hoje não deixa nenhuma conta à frente descoberta.
- Entrada atrasada não conta até aparecer: o erro fica do lado seguro.
- Gasto novo não é adivinhado. A tela "De onde vem essa conta" abre a soma.

### Próximo passo

Uma ação só, em ordem fixa (`nextStep`): lançamento recusado, fatura vencida, saldo
que vai faltar, conta dos próximos 2 dias, revisão, fechamento, compra que já dá,
dinheiro a separar. Sem nada a fazer, o cartão some.

### Entre as minhas contas

Dois lançamentos que já existem viram uma transferência com um único `UPDATE` das
duas linhas: o gatilho que confere as pontas roda no fim do comando, então um valor
que não bate desfaz tudo. Se só uma ponta existe, o app cria a outra com chave
própria (ADR 0043) e a apaga se juntar falhar. Não precisou de migration.

### Fatura automática e extrato repetido

- `lancar_fatura_inter` compara data, valor e texto com o que já entrou por fora
  daquela mensagem, contando as iguais: a fatura em dois e-mails não dobra, e duas
  compras iguais no mesmo dia continuam valendo.
- O registro de importação que as faturas automáticas dividem não pode ser
  apagado. Excluir a conta da pessoa continua levando tudo.
- Ao importar arquivo, o app aponta as linhas com mesmo dia e valor e texto
  diferente, e deixa de fora por padrão. As chaves continuam calculadas sobre o
  arquivo inteiro, iguais às do site.

## Consequências

- A migration `20261225090000` só vale na produção quando o dono aplicar. Até lá o
  app já recusa desfazer a importação dividida.
- O histórico de um ano fica na memória enquanto a folha de lançar está aberta.
- O valor por dia depende de a pessoa lançar: conta esquecida não entra. A tela diz
  isso em vez de prometer precisão.
