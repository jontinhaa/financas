/**
 * O período que a pessoa citou quando não é um mês: "hoje", "semana passada",
 * "em 2025", "na sexta". Sem isto, a pergunta recebia o total do mês sem
 * avisar. Período em andamento vai até hoje: parcela futura não foi gasta.
 */
import { weekdayOf } from '../insights/period.ts'
import { monthRange, monthOf, shiftMonth } from '../ledger/month.ts'
import { addDays, isLocalDate, type LocalDate } from '../time.ts'

export interface QuestionSpan {
  from: LocalDate
  /** O dia seguinte ao último (fora do período). */
  until: LocalDate
  /** Como abrir a frase: "Hoje", "Na semana passada", "Em 2025". */
  label: string
}

const WEEKDAYS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado']
const WEEKDAY_LABELS = [
  'No domingo',
  'Na segunda',
  'Na terça',
  'Na quarta',
  'Na quinta',
  'Na sexta',
  'No sábado',
]
const MAX_DAYS_BACK = 366

interface Match {
  span: QuestionSpan
  /** Quantas palavras, a partir de `at`, falam do período. */
  size: number
}

function matchAt(words: readonly string[], at: number, today: LocalDate): Match | null {
  const [a = '', b = '', c = ''] = words.slice(at, at + 3)
  const tomorrow = addDays(today, 1)
  const make = (from: LocalDate, until: LocalDate, label: string, size: number): Match => ({
    span: { from, until, label },
    size,
  })
  const monday = addDays(today, -((weekdayOf(today) + 6) % 7))

  if (a === 'hoje') return make(today, tomorrow, 'Hoje', 1)
  if (a === 'ontem') return make(addDays(today, -1), today, 'Ontem', 1)
  if (a === 'anteontem') return make(addDays(today, -2), addDays(today, -1), 'Anteontem', 1)
  if (a === 'fim' && b === 'de' && c === 'semana') {
    // O mais recente que já começou.
    const saturday = addDays(today, -((weekdayOf(today) + 1) % 7))
    const end = addDays(saturday, 2)
    return make(saturday, end < tomorrow ? end : tomorrow, 'No fim de semana', 3)
  }
  if (/^(esta|essa|nesta|nessa)$/.test(a) && b === 'semana') {
    return make(monday, tomorrow, 'Nesta semana', 2)
  }
  if ((a === 'semana' && b === 'passada') || (a === 'ultima' && b === 'semana')) {
    return make(addDays(monday, -7), monday, 'Na semana passada', 2)
  }
  if (a === 'ano' && b === 'passado') return year(Number(today.slice(0, 4)) - 1, 2)
  if (/^(este|esse|neste|nesse)$/.test(a) && b === 'ano') return year(Number(today.slice(0, 4)), 2)
  if (a === 'ultimos' && /^\d{1,3}$/.test(b)) {
    const n = Number(b)
    if (n >= 1 && c === 'dias' && n <= MAX_DAYS_BACK) {
      return make(addDays(today, 1 - n), tomorrow, `Nos últimos ${b} dias`, 3)
    }
    if (n >= 1 && c === 'semanas' && n <= 52) {
      return make(addDays(today, 1 - n * 7), tomorrow, `Nas últimas ${b} semanas`, 3)
    }
    if (n >= 1 && c === 'meses' && n <= 24) {
      const first = monthRange(shiftMonth(monthOf(today), 1 - n)).first
      return make(first, tomorrow, `Nos últimos ${b} meses`, 3)
    }
  }
  if (a === 'dia' && /^\d{1,2}$/.test(b)) {
    const month = monthOf(today)
    const pick = (m: string) => `${m}-${b.padStart(2, '0')}`
    const day = pick(month) <= today ? pick(month) : pick(shiftMonth(month, -1))
    // "dia 5 de novembro" cita o mês: aqui só o dia solto.
    if (isLocalDate(day) && c !== 'de') return make(day, addDays(day, 1), `No dia ${b}`, 2)
  }
  const weekday = WEEKDAYS.indexOf(a)
  if (weekday !== -1) {
    const day = addDays(today, -((weekdayOf(today) - weekday + 7) % 7))
    return make(day, addDays(day, 1), WEEKDAY_LABELS[weekday] ?? '', b === 'feira' ? 2 : 1)
  }
  if (/^20\d\d$/.test(a)) return year(Number(a), 1)
  return null

  function year(y: number, size: number): Match | null {
    const from = `${String(y)}-01-01`
    if (from > today) return null
    const end = `${String(y + 1)}-01-01`
    const running = end > tomorrow
    return make(from, running ? tomorrow : end, running ? 'Neste ano' : `Em ${String(y)}`, size)
  }
}

/** O período citado e a frase sem ele. null = nenhum. */
export function mentionedSpan(
  words: readonly string[],
  today: LocalDate,
): { span: QuestionSpan; rest: string[] } | null {
  for (let at = 0; at < words.length; at++) {
    const found = matchAt(words, at, today)
    if (found === null) continue
    // "até hoje" é o mês até agora, não o dia; "março de 2025" é o mês.
    if (words[at - 1] === 'ate') return null
    const before = words[at - 1]
    const start = before !== undefined && /^(em|no|na|nos|nas|de|do|da)$/.test(before) ? at - 1 : at
    return {
      span: found.span,
      rest: [...words.slice(0, start), ...words.slice(at + found.size)],
    }
  }
  return null
}
