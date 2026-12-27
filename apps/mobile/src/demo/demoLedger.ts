/**
 * Demonstração: um ano de lançamentos INVENTADOS, gerados com semente fixa, para
 * ver o app sem entrar em conta nenhuma. Só existe no APK de teste.
 */
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import {
  addDays,
  monthOf,
  planKindOf,
  runMonitors,
  shiftMonth,
  type LocalDate,
} from '@financas/core'

const CATEGORIES: [string, 'expense' | 'income'][] = [
  ['Moradia', 'expense'],
  ['Mercado', 'expense'],
  ['Comer fora', 'expense'],
  ['Transporte', 'expense'],
  ['Lazer', 'expense'],
  ['Assinaturas', 'expense'],
  ['Saúde', 'expense'],
  ['Casa', 'expense'],
  ['Educação', 'expense'],
  ['Salário', 'income'],
  ['Freela', 'income'],
]
const FOOD = ['Cantina da Praça', 'Tacacá da Esquina', 'Padaria Aurora', 'Açaí do Mirante']
const MARKET = ['Mercado Igarapé', 'Mercado Igarapé', 'Hortifruti Vila Nova']
const FUN = ['Cine Marajó', 'Quadra de areia', 'Livraria do Largo']
const RIDE = ['Posto Rio Capim', 'Passagem intermunicipal', 'Corrida de app']

function randomFrom(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const MONTHLY_SAVING = 95000
/** Luz de cada mês, do mais novo ao mais antigo. */
const POWER = [16890, 17340, 15820, 14960, 15210, 16480, 17750, 18020, 16130, 15540, 16670]

export function createDemoLedger(today: LocalDate): FakeLedgerGateway {
  const ledger = new FakeLedgerGateway()
  ledger.categories = CATEGORIES.map(([name, kind]) => ({
    id: crypto.randomUUID(),
    name,
    kind,
    parentId: null,
    archivedAt: null,
  }))
  const bank = ledger.addAccount({ name: 'Banco Norte', openingBalanceCents: 121500 })
  const wallet = ledger.addAccount({ name: 'Carteira', kind: 'cash', openingBalanceCents: 140000 })
  const saved = ledger.addAccount({ name: 'Reserva', kind: 'savings', openingBalanceCents: 400000 })
  const card = ledger.addAccount({
    name: 'Cartão Norte',
    kind: 'credit_card',
    card: { closingDay: 28, dueDay: 5, limitCents: 250000 },
  })

  const random = randomFrom(2611)
  const pick = (list: readonly string[]) => list[Math.floor(random() * list.length)] ?? ''
  const between = (min: number, max: number) => Math.round(min + random() * (max - min))
  const limit = addDays(today, 40)
  const add = (
    on: LocalDate,
    description: string,
    category: string,
    accountId: string,
    amountCents: number,
    scheduled = false,
  ) => {
    // Futuro só o que a pessoa já deixou marcado.
    if (on > (scheduled ? limit : today)) return
    ledger.addTransaction({
      accountId,
      categoryId: ledger.category(category).id,
      amountCents,
      occurredOn: on,
      description,
    })
  }

  const current = monthOf(today)
  for (let back = 11; back >= -1; back--) {
    const month = shiftMonth(current, -back)
    const day = (d: number): LocalDate => `${month}-${String(d).padStart(2, '0')}`
    add(day(5), 'Salário', 'Salário', bank.id, 320000, true)
    if (back % 3 === 0) add(day(18), 'Site para cliente', 'Freela', bank.id, 60000 + back * 2500)
    add(day(3), 'Academia Movimento', 'Saúde', card.id, -8990)
    add(day(8), 'Streaming Arara', 'Assinaturas', card.id, back > 3 ? -2790 : -3290)
    add(day(10), 'Aluguel', 'Moradia', bank.id, -85000)
    add(day(12), 'Música Uirapuru', 'Assinaturas', card.id, -2190)
    add(day(15), 'Internet fibra', 'Moradia', bank.id, -9990)
    const next = `${shiftMonth(month, 1)}-01`
    for (let on = day(1); on < next && on <= today; on = addDays(on, 1)) {
      const weekday = new Date(`${on}T12:00:00Z`).getUTCDay()
      const party = weekday === 5 || weekday === 6
      if (weekday === 6 && random() < 0.92)
        add(on, pick(MARKET), 'Mercado', card.id, -between(6500, 18500))
      if (random() < (party ? 0.62 : 0.24))
        add(
          on,
          pick(FOOD),
          'Comer fora',
          random() < 0.75 ? card.id : wallet.id,
          -between(900, party ? 7100 : 3500),
        )
      if (random() < 0.13) add(on, pick(RIDE), 'Transporte', card.id, -between(1200, 7700))
      if (random() < (party ? 0.14 : 0.02))
        add(on, pick(FUN), 'Lazer', card.id, -between(2500, 9000))
      if (random() < 0.028) add(on, 'Farmácia Boa Vida', 'Saúde', card.id, -between(1500, 6500))
      if (random() < 0.018) add(on, 'Ferragem Central', 'Casa', bank.id, -between(2500, 11500))
    }
  }

  const move = (on: LocalDate, to: string, amountCents: number, description: string) => {
    const transferId = crypto.randomUUID()
    for (const [accountId, cents] of [
      [bank.id, -amountCents],
      [to, amountCents],
    ] as const) {
      ledger.addTransaction({
        accountId,
        amountCents: cents,
        occurredOn: on,
        description,
        transferId,
      })
    }
  }
  // Todo mês um pedaço do salário vai para a reserva: o banco não junta o ano inteiro.
  for (let back = 11; back >= 0; back--) {
    const on: LocalDate = `${shiftMonth(current, -back)}-06`
    if (on <= today) move(on, saved.id, MONTHLY_SAVING, 'Para a reserva')
  }

  // Cada fatura fechada foi paga no vencimento, saindo do banco.
  for (let back = 11; back >= 0; back--) {
    const due: LocalDate = `${shiftMonth(current, -back)}-05`
    if (due > today) continue
    const closes: LocalDate = `${shiftMonth(current, -back - 1)}-28`
    const opens: LocalDate = `${shiftMonth(current, -back - 2)}-28`
    const total = ledger.transactions
      .filter((t) => t.accountId === card.id && t.transferId === null)
      .filter((t) => t.occurredOn >= opens && t.occurredOn < closes)
      .reduce((sum, t) => sum - t.amountCents, 0)
    if (total === 0) continue
    move(due, card.id, total, 'Pagamento da fatura')
  }
  // Contas com vencimento: o aluguel já reconhecido, a luz que varia e o IPTU do ano.
  const onDay = (month: string, d: number): LocalDate => `${month}-${String(d).padStart(2, '0')}`
  const lastMonth = shiftMonth(current, -1)
  for (const [name, amountCents, varies, cadence, firstDueOn, category] of [
    ['Aluguel', 85000, false, 'monthly', onDay(lastMonth, 10), 'Moradia'],
    ['Energia', 16400, true, 'monthly', onDay(current, 28), 'Moradia'],
    ['Escola de inglês', 21000, false, 'monthly', addDays(today, -3), 'Educação'],
    ['IPTU', 48000, false, 'yearly', addDays(today, 75), 'Moradia'],
  ] as const) {
    ledger.billBook.bills.push({
      id: crypto.randomUUID(),
      name,
      amountCents,
      varies,
      cadence,
      firstDueOn,
      endsOn: null,
      categoryId: ledger.category(category).id,
      accountId: bank.id,
      seriesKey: null,
    })
  }
  // O histórico das duas que variam ou venceram: sem ele, a estimativa sairia do nada.
  const schoolDay = Math.min(Number(addDays(today, -3).slice(8, 10)), 28)
  for (const [i, cents] of POWER.entries()) {
    const month = shiftMonth(current, -1 - i)
    add(onDay(month, 28), 'Energia', 'Moradia', bank.id, -cents)
    // Se o vencimento em aberto é do mês passado, o pago mais novo é o anterior.
    if (month !== monthOf(addDays(today, -3))) {
      add(onDay(month, schoolDay), 'Escola de inglês', 'Educação', bank.id, -21000)
    }
  }
  const [rent] = ledger.billBook.bills
  for (const month of [lastMonth, current]) {
    const paid = ledger.transactions.find(
      (t) => t.description === 'Aluguel' && monthOf(t.occurredOn) === month,
    )
    if (rent !== undefined && paid !== undefined) {
      ledger.billBook.payments.push({
        billId: rent.id,
        dueOn: onDay(month, 10),
        status: 'paid',
        transactionId: paid.id,
      })
    }
  }
  for (const [category, plannedCents] of [
    ['Mercado', 60000],
    ['Comer fora', 35000],
    ['Transporte', 25000],
  ] as const) {
    ledger.budgets.push({
      categoryId: ledger.category(category).id,
      month: shiftMonth(current, -2),
      plannedCents,
    })
  }
  // Um jantar que ela pagou por duas pessoas, e o Pix de uma delas.
  ledger.addTransaction({
    accountId: bank.id,
    categoryId: ledger.category('Comer fora').id,
    amountCents: -18000,
    occurredOn: addDays(today, -6),
    description: 'Jantar do time',
  })
  const dinner = ledger.transactions.at(-1)
  if (dinner !== undefined) {
    for (const [debtorName, amountCents] of [
      ['Bia', 6000],
      ['Caio', 6000],
    ] as const) {
      ledger.addReimbursement({ expenseTransactionId: dinner.id, debtorName, amountCents })
    }
  }
  ledger.addTransaction({
    accountId: bank.id,
    amountCents: 4000,
    occurredOn: addDays(today, -1),
    description: 'Pix recebido Bia Souza',
  })
  add(addDays(today, -2), 'Tarifa pacote de serviços', 'Casa', bank.id, -1290)
  // Uma linha da fatura automática que parece a última compra dela no cartão.
  const lunch = ledger.transactions.findLast(
    (t) => t.accountId === card.id && t.categoryId === ledger.category('Comer fora').id,
  )
  if (lunch !== undefined) {
    ledger.leftovers.lines.push({
      msg: 'demonstracao',
      order: 1,
      description: 'REST E LANCH EXEMPLO LTDA',
      amountCents: lunch.amountCents,
      occurredOn: lunch.occurredOn,
      reason: 'parece com um que você já lançou',
      installment: null,
      twin: { ...lunch },
    })
  }
  // A sobra de dois fechamentos, anotada em metas.
  for (const [name, targetCents, months] of [
    ['Viagem para a praia', 300000, [70000, 55000]],
    ['Reserva de emergência', null, []],
  ] as const) {
    const id = crypto.randomUUID()
    ledger.goals.push({ id, name, targetCents, archived: false })
    for (const [i, amountCents] of months.entries()) {
      ledger.goalAllocations.push({
        id: crypto.randomUUID(),
        goalId: id,
        month: shiftMonth(current, -1 - i),
        amountCents,
      })
    }
  }
  for (const [title, amountCents, days, priority, saved, details] of [
    ['Férias em Alter do Chão', 190000, 12, 1, [120000, 89000], {}],
    ['Notebook', 980000, 9, 2, [150000, 135000], {}],
    ['Carro usado', 2490000, 21, 3, [100000], { condition: 'used' }],
  ] as const) {
    const wish = ledger.addWish({ title, amountCents, remindOn: addDays(today, days) })
    ledger.planBook.plans.push({
      wishId: wish.id,
      kind: planKindOf(title),
      priority,
      priceSource: 'typed',
      priceAsOf: addDays(today, -days),
      targetMonth: null,
      targetIsFirm: false,
      tradeInCents: 0,
      savedElsewhereCents: 0,
      chosenMonthlyCents: null,
      details,
      offers: [],
      lastSnapshot: null,
    })
    for (const [i, cents] of saved.entries()) {
      ledger.planBook.deposits.push({
        id: crypto.randomUUID(),
        wishId: wish.id,
        amountCents: cents,
        happenedOn: addDays(today, -20 - 30 * i),
      })
    }
  }
  for (const [pattern, category, hits] of [
    ['mercado igarape', 'Mercado', 14],
    ['posto rio capim', 'Transporte', 6],
    ['cine marajo', 'Lazer', 1],
  ] as const) {
    ledger.rules.push({
      id: crypto.randomUUID(),
      pattern,
      categoryId: ledger.category(category).id,
      hits,
      updatedAt: `${today}T12:00:00Z`,
    })
  }
  for (const name of ['Viagem de julho', 'Casa nova']) {
    ledger.tags.push({ id: crypto.randomUUID(), name })
  }
  watchYesterday(ledger, today)
  return ledger
}

/** Os avisos saem dos vigias de verdade, com o que já estava lançado ontem. */
function watchYesterday(ledger: FakeLedgerGateway, today: LocalDate) {
  const yesterday = addDays(today, -1)
  const drafts = runMonitors({
    now: { date: yesterday, time: '11:30' },
    transactions: ledger.transactions
      .filter((t) => t.occurredOn <= yesterday)
      .map((t) => ({ ...t, installmentGroupId: null })),
    categories: ledger.categories,
    budgets: ledger.budgets,
    reimbursements: ledger.reimbursements,
    firstActivity: ledger.transactions.map((t) => t.occurredOn).sort()[0] ?? null,
    rules: ledger.monitors.map((m) => ({
      id: m.id,
      monitorKey: m.monitorKey,
      dayOfMonth: null,
      localTime: '09:00',
    })),
  })
  for (const { monitorKey, payload } of drafts) {
    ledger.addAlert({ monitorKey, payload, createdAt: `${yesterday}T14:30:00Z` })
  }
}
