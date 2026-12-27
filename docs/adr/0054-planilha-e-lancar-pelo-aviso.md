# 0054 — Planilha dos lançamentos e lançar direto do aviso do banco

Status: proposto (2026-12-25).

## Contexto
A exportação saía só em JSON, que quase ninguém abre. A compra avisada pelo banco chegava sem conta e sem categoria, mesmo num lugar em que a pessoa já tinha lançado várias vezes. E a conta de valor que muda, como a luz, contava duas vezes quando o extrato trazia outro nome, sem o app perguntar.

## Decisão
- **Planilha (CSV)** feita no aparelho a partir da mesma exportação completa: mesma exigência de 2FA, mesmo registro na segurança e nenhuma mudança no banco. Ponto e vírgula, vírgula nos centavos, data brasileira e marca de acento, como o Excel em português abre. Texto que começa como fórmula recebe um apóstrofo, porque a descrição vem do banco e de terceiros. Se o pacote vier num formato que o app não conhece, ele avisa em vez de entregar faltando. O JSON com tudo continua ao lado.
- **Lugar conhecido** (`knownPlace`): o último lançamento com o mesmo nome diz de que conta costuma sair. Nome pela metade só vale se levar a um lugar só. Vale na frase do Financin, no lançamento e no aviso do banco. Conta dita na frase ganha sempre.
- **Lançar pelo aviso:** o cartão mostra categoria e conta, que se trocam ali. Com as duas, "Lançar" grava direto e oferece desfazer; faltando uma, "Completar" abre a tela preenchida. "Lançar as N" aparece com duas ou mais completas. Continua valendo o ADR 0050: nada é lançado sem o toque da pessoa. A conta de sempre só é sugerida se combinar com o aviso (crédito no cartão, o resto fora dele).
- **A mesma compra em dois avisos:** o banco e a carteira do celular (Google ou Samsung) avisam a mesma compra. Mesmo valor e até um dia de distância, um aviso de cada lado: o segundo sai do lote, não se lança sozinho, e o app pergunta "É a mesma" ou "São duas". Vale também quando o outro já foi lançado. Dois avisos do mesmo aplicativo continuam sendo duas compras.
- **Conta de um banco não serve ao aviso de outro:** se a conta de sempre traz o nome de outro banco da lista, o app não sugere.
- **O que a pessoa escolheu à mão fica.** Conta, categoria e parcelas escolhidas não mudam com o nome do lugar nem com o toque numa sugestão. Escolher parcelas fixa o cartão daquela hora, e lançamento parcelado sem conta dita só recebe cartão.
- **Lote que para no meio** diz quantas entraram e deixa desfazer essas.
- **Conta de valor que muda:** o app também pergunta "É a mesma conta?" quando um nome veio uma vez por mês, perto do dia e com até 30% de diferença, em três meses ou mais. Ele só pergunta: nada é ligado nem pago sozinho. Completa o ADR 0051.
- **Sair das dívidas** mostra o custo total e compara com pagar metade a mais por mês e com usar o que está guardado, dizendo quanto sobraria. Só a conta: o app não sugere crédito novo nem diz para usar a reserva.
- **Retrospectiva** pode ser mandada sem nenhum valor.

## Consequências
- O nome do lugar é comparado sem acento e sem maiúsculas, como nas regras de categoria.

## Alternativas
- **Planilha .xlsx:** pediria uma dependência nova para o mesmo resultado.
