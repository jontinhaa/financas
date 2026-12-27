/**
 * Contas a pagar com histórias sorteadas (falha V2): contas e cobranças de mesmo valor,
 * mesmo dia, nomes parecidos, Pix toda semana, tudo em ordem embaralhada. Só paga uma conta
 * a cobrança que é dela mesmo; o resto, no máximo, vira pergunta. Tudo inventado.
 */
import { expect, it } from 'vitest'

import { addMonthsClamped } from '../card/cycle.ts'
import { addDays } from '../time.ts'
import { billDues, guessBillSeries, type Bill, type BillCharge } from './bills.ts'

/** Rodei com 20 mil; no CI bastam estas. */
const STORIES = 600

function dice(seed: number) {
  let s = seed
  return (min: number, max: number) => {
    s = (s * 1103515245 + 12345) % 2147483648
    return min + ((s >> 8) % (max - min + 1))
  }
}

const MONTHS = ['2026-09', '2026-10', '2026-11', '2026-12']
const NAMES = ['academia', 'internet', 'aluguel', 'escola']
const SHOPS = ['video premium', 'pix maria', 'loja sol']

it('conta só fica paga pela cobrança dela, uma por vencimento, em qualquer ordem', () => {
  let paidOnes = 0
  let questions = 0
  for (let story = 1; story <= STORIES; story++) {
    const roll = dice(story * 7919)
    const pick = <T>(list: readonly T[]): T => list[roll(0, list.length - 1)] as T
    const shuffle = <T>(list: readonly T[]): T[] =>
      list
        .map((v) => ({ v, k: roll(0, 1e6) }))
        .sort((a, b) => a.k - b.k)
        .map(({ v }) => v)

    const bills: Bill[] = NAMES.slice(0, roll(1, 4)).map((name, i) => ({
      id: `conta${String(i)}`,
      name,
      amountCents: pick([10_000, 10_000, 20_000]),
      varies: false,
      cadence: 'monthly',
      firstDueOn: `${pick(['2026-09', '2026-12'])}-${pick(['05', '10', '12'])}`,
      endsOn: null,
      categoryId: null,
      accountId: null,
      seriesKey: null,
    }))
    /** Como a cobrança de cada conta vem no extrato: com o nome da conta, ou com o da empresa. */
    const company = new Map(
      bills.map((b) => [b.id, roll(0, 1) === 0 ? b.name : `empresa ${b.name}`]),
    )
    const truth = new Map<string, string>()
    const charges: BillCharge[] = []
    const charge = (nameKey: string, occurredOn: string, amountCents: number, of?: string) => {
      const id = `c${String(charges.length)}`
      charges.push({
        id,
        occurredOn,
        amountCents,
        seriesKey: `#${nameKey}`,
        nameKey,
        accountId: 'c',
      })
      if (of !== undefined) truth.set(id, of)
    }
    for (const b of bills) {
      for (const month of MONTHS) {
        if (roll(0, 3) === 0) continue
        const due = addMonthsClamped(`2026-09-${b.firstDueOn.slice(8)}`, MONTHS.indexOf(month))
        charge(company.get(b.id) ?? '', addDays(due, roll(-3, 5)), b.amountCents, b.id)
      }
    }
    for (const shop of SHOPS.slice(0, roll(0, 3))) {
      const cents = pick([10_000, 20_000])
      if (roll(0, 1) === 0) {
        for (const month of MONTHS)
          charge(shop, `${month}-${pick(['04', '05', '10', '12'])}`, cents)
      } else {
        for (let on = '2026-11-02'; on < '2026-12-28'; on = addDays(on, 7)) charge(shop, on, cents)
      }
    }

    // A pessoa responde a verdade a cada pergunta, até o app não ter mais nenhuma.
    let book = shuffle(bills)
    const rows = shuffle(charges)
    for (let turn = 0; ; turn++) {
      expect(turn, `história ${String(story)}: pergunta sem fim`).toBeLessThan(30)
      const [asked] = guessBillSeries(book, rows)
      if (asked === undefined) break
      questions += 1
      const [id, sample] = asked
      const same = company.get(id) === sample.nameKey
      const hash = sample.seriesKey ?? ''
      book = book.map((b) =>
        b.id !== id
          ? b
          : same
            ? { ...b, seriesKey: hash }
            : { ...b, otherSeries: [...(b.otherSeries ?? []), hash] },
      )
      check(book, rows)
    }
    check(book, rows)

    function check(now: Bill[], all: BillCharge[]) {
      const input = { payments: [], today: '2026-12-15', from: '2026-09-01', to: '2026-12-31' }
      const dues = billDues({ ...input, bills: now, charges: all })
      const told = `história ${String(story)}`
      const used = dues.flatMap((d) => d.charge?.id ?? [])
      expect(new Set(used).size, `${told}: cobrança paga duas contas`).toBe(used.length)
      for (const due of dues) {
        if (due.charge !== null) {
          paidOnes += 1
          expect(truth.get(due.charge.id), `${told}: paga pela cobrança de outra`).toBe(due.bill.id)
        }
        // Só fica em aberto se a cobrança dela não veio, ou se veio com um nome que ninguém confirmou.
        else {
          const known = due.bill.seriesKey !== null || company.get(due.bill.id) === due.bill.name
          const came = all.some(
            (c) =>
              truth.get(c.id) === due.bill.id &&
              Math.abs(Date.parse(c.occurredOn) - Date.parse(due.dueOn)) <= 5 * 86_400_000,
          )
          expect(
            known && came,
            `${told}: ${due.bill.name} ${due.dueOn} veio e não reconheceu`,
          ).toBe(false)
        }
      }
      // A ordem em que as contas e as cobranças chegam não muda nada.
      const other = billDues({ ...input, bills: [...now].reverse(), charges: [...all].reverse() })
      const seen = (list: typeof dues) =>
        list.map((d) => `${d.bill.id}|${d.dueOn}|${d.charge?.id ?? ''}`).sort()
      expect(seen(other), `${told}: a ordem mudou o resultado`).toEqual(seen(dues))
    }
  }
  expect(paidOnes).toBeGreaterThan(STORIES)
  expect(questions).toBeGreaterThan(STORIES / 10)
})
