# ADR 0051: Fatura automática que pergunta, fatura em CSV e fila de contas pagas

- **Status:** aceita
- **Data:** 2026-12-25
- **Fatia:** 22 (app Android)
- **Completa:** ADR 0015, 0043, 0044, 0048 e 0050

## Contexto

O QA do app achou contas que somavam duas vezes ou sumiam. Com o app, lançar no cartão na hora
ficou comum, e a fatura automática do Inter não olhava o que a pessoa já tinha lançado.

## Decisão

### Fatura automática do Inter (`20261225190000`)

1. **Um lançamento vale por uma compra só.** Quem já é o par de uma linha não serve para outra, a
   não ser que seja a mesma compra: a mesma linha em outro e-mail da mesma fatura (mesmo
   vencimento), ou outra parcela dela. Sem isso, a passagem do dia 4 sumia porque a do dia 2, igual,
   já tinha sido reconhecida na fatura anterior (falha V1), e a segunda compra parcelada igual sumia
   na mesma fatura (V9).
2. **Certo é mesmo valor, mesmo texto e mesmo dia**, ou outra parcela de uma compra que já tem par:
   nada entra. **O resto pergunta em Conferir:** outro dia (até 3), outro nome, a compra inteira de
   uma parcelada, ou uma igual, do mesmo dia, que veio em outra fatura. A linha não vira lançamento
   enquanto espera, nem para revisar, porque o para revisar também soma. "É a mesma" liga as duas, e
   as próximas parcelas são reconhecidas sozinhas. "É outra" recusa aquele lançamento: se houver mais
   um parecido, o app pergunta dele; se não, lança.
   As certas escolhem primeiro, em duas passadas, e a dúvida não reserva o lançamento: reservar
   fazia a linha seguinte entrar em dobro, calada.
3. **O que a função não entende** (sem data, acordo, Pix no crédito, pagamento sem par) aparece no
   mesmo lugar, com "Lançar" ou "Deixar de fora". Antes ficava só no banco (falha JJ).
4. **Falta dinheiro entre o total da fatura e o lido:** avisa o valor. Contar linhas não lidas
   avisaria todo mês, porque total e limite também são linhas com valor.
5. Decidir uma linha refaz só ela: refazer a fatura relançaria o que a pessoa já excluiu.
6. O que a função já lançou não muda. Os dobrados antigos ficam para a pessoa excluir.
7. Numa fatura só de parcelas, a parcela entra no mês dela. Antes entrava no dia da compra.

### Outros números

- **"É o mesmo" leva junto a conta paga** e a conta do ano ligadas ao lançamento à mão.
- **Conta a pagar só fica paga sozinha sem dúvida:** pela cobrança que a pessoa ligou (com valor até
  25% diferente, se é fixo) ou pelo próprio nome da conta com o mesmo valor. Cobrança de outro nome,
  com o mesmo valor e no mesmo dia, vira a pergunta "É a mesma conta?" (falha V2: a assinatura de
  vídeo pagava a academia). O sim liga as duas; o não fica em `bills.other_series`, em hash, e não
  volta. Até a resposta, as duas contam na previsão. Isso muda a falha B15, que juntava pelo valor.
- **"Voltar para em aberto" vale para qualquer conta paga**, também a reconhecida: fica gravado como
  `open`, e naquele vencimento o app não reconhece mais nada sozinho.
- Cada cobrança paga um vencimento só: o valor exato escolhe primeiro, depois o dia mais perto.
- **"Livre por dia"**: só conta o que mexe nas contas do dia a dia; transferência entre contas
  próprias não é a próxima entrada.
- **O saldo do Telegram para em hoje**, como no app (pendência do ADR 0038). "Quanto gastei"
  também.
- **"E se eu comprar"**: a compra em teste é um gasto a mais, não consome o gasto de sempre do mês.

### Fatura de cartão em CSV

O ADR 0015 esperava um arquivo real. Entram agora o do Nubank e os que trazem coluna de cartão. No
do Nubank a compra é sempre positiva, então ele sempre troca de sinal. Nos outros, quem diz o
sentido é o pagamento ou o estorno; tudo de um sinal só é compra. Misturado e sem pista, a tela
mostra uma linha e pergunta se é compra: a maioria enganava em fatura pequena (falha V3). CSV que não diz o que é segue a conta escolhida; numa conta comum, com tudo positivo, a tela avisa.
Crédito e débito em colunas separadas e ponto decimal também entram.

### Sem internet

- "Paguei" e "neste mês não tem" entram na fila do ADR 0043, depois do gasto a que se ligam.
- "Só esta parcela" de uma compra que ainda não subiu guarda o número da parcela e a retira no
  envio.
- O aparelho pergunta ao servidor uma marca (quantos lançamentos e quando foi a última mudança) e
  só baixa o histórico se ela mudou, ou a cada 30 minutos de uso. Mudar algo por aqui esquece a
  marca: criar no celular e excluir no Telegram dava a mesma contagem (falha V4).
- Trinta minutos parado, sem trava de tela, sai da conta como sessão que caiu: a fila fica para a
  mesma pessoa (falha V5).
- Sair da conta avisa, em qualquer tela, o que ainda não subiu.

### Compra avisada pelo banco

- Cada lançamento dá baixa em um aviso só. Compra recusada não é gasto; parcelada entra parcelada.
- A sessão que cai sozinha não desliga a leitura. Se outra pessoa entra depois, desliga e apaga.
- Dois avisos iguais com chaves diferentes são duas compras, e o lançamento dá baixa no de dia mais
  perto.
- "Cancelada", "suspensa" e parecidas não contam no nome da loja nem no conselho do fim ("se não
  reconhece, a compra pode ser cancelada"), desde que o banco também diga que passou ("aprovada",
  "você pagou"). Sem isso, "em PADARIA SOL NEGADA" pode ser a notícia, e o aviso não vira sugestão
  (falha W4). O mesmo vale para um aviso todo em maiúsculas.

## Consequências

- Até a migration entrar na produção, o app e o site seguem sem a lista da fatura, e fatura em CSV
  é recusada pelo banco com o recado de usar OFX.
- Uma compra que a pessoa ainda não respondeu fica fora da soma. É o erro escolhido: contar a
  menos, com um aviso na tela, em vez de contar em dobro calado.
- As frases dos bancos e os CSVs foram testados com exemplos inventados.
- A regra da fatura e a das contas a pagar têm teste com histórias sorteadas
  (`23_fatura_sorteada.test.sql` e `bills.sorteio.test.ts`): cada compra termina no app uma vez.
- **Tempo da fatura (falha W1):** a primeira versão relia todas as faturas a cada linha, e o JIT do
  Postgres 17 gastava segundos compilando a consulta. Agora ela filtra antes por data e valor, usa
  índice para achar o par, guarda o plano entre as linhas e roda sem JIT. Medido com 12 faturas de
  60 linhas e 2.500 lançamentos: de mais de 90 s para 0,1 s. No pior caso montado (24 faturas de
  120 linhas, 3 mil lançamentos e 100 dúvidas), de 5 s sem JIT para 0,35 s; abrir as dúvidas, de
  3,8 s para 0,3 s.
- Reler a mesma mensagem da fatura troca as linhas dela e perde as respostas de "É a mesma" com dia
  diferente: o app pergunta de novo.

## Voltar atrás

Recriar `lancar_fatura_inter` da `20261225090000`, `merge_manual_duplicate` da `20261211120000`,
`bot_balance_rows` da `20261213120000`, `import_transactions` da `20261210120000` e
`export_my_data` da `20261225150000`; apagar `settle_inter_line`, `inter_invoice_leftovers`,
`check_inter_invoice` e as funções `private.inter_*`, `private.same_inter_*` e
`private.lancar_linhas_inter`. As colunas `decisao`, `recusados`, `conferida_em` e `other_series` podem ficar;
as marcas `open` de `bill_payments` precisam sair antes de voltar a regra antiga.
