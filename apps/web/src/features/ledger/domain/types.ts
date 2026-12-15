/**
 * Formas dos dados de contas, categorias e lançamentos que a interface usa.
 * O adaptador do Supabase converte as linhas do banco (snake_case) para estas.
 */
import type {
  ACCOUNT_KINDS,
  Cadence,
  Cents,
  ImportFormat,
  LocalDate,
  MonitorKey,
  SeriesStatus,
  TransactionInput,
  TransactionKind,
  WishStatus,
  YearMonth,
} from '@financas/core'

export type AccountKind = (typeof ACCOUNT_KINDS)[number]

/** Dias do ciclo e limite do cartão (ADR 0015). Só existe em conta cartão. */
export interface CardSettings {
  closingDay: number
  dueDay: number
  /** null = limite não informado. */
  limitCents: Cents | null
}

export interface Account {
  id: string
  name: string
  kind: AccountKind
  openingBalanceCents: Cents
  /** null = ativa. */
  archivedAt: string | null
  /** Presente só em conta cartão. */
  card: CardSettings | null
}

export interface AccountInput {
  name: string
  kind: AccountKind
  openingBalanceCents: Cents
  /** Obrigatório em conta cartão; null nas outras. */
  card: CardSettings | null
}

export interface Category {
  id: string
  name: string
  kind: TransactionKind
  /** null = categoria de primeiro nível. */
  parentId: string | null
  archivedAt: string | null
}

export interface CategoryInput {
  name: string
  kind: TransactionKind
  parentId: string | null
}

export type TransactionSource = 'manual' | 'import' | 'telegram' | 'app_chat'

export interface Transaction {
  id: string
  accountId: string
  categoryId: string | null
  /** Negativo = saída, positivo = entrada. */
  amountCents: Cents
  occurredOn: LocalDate
  description: string
  source: TransactionSource
  status: 'pending_review' | 'confirmed'
  createdAt: string
  /** Importação de onde veio; null = não veio de extrato. */
  importId: string | null
  /** Descrição como veio no extrato (não muda ao editar); null = não importado. */
  bankDescription: string | null
  tagIds: string[]
  /** Par da transferência (pagamento de fatura); null = lançamento comum. */
  transferId: string | null
  /** Parcela de uma compra parcelada no cartão; null = à vista. */
  installment: InstallmentInfo | null
}

export interface InstallmentInfo {
  groupId: string
  /** De 1 a count. */
  number: number
  count: number
}

/** Compra parcelada: as parcelas já vêm calculadas pelo core (installmentSchedule). */
export interface InstallmentPurchaseInput {
  accountId: string
  categoryId: string | null
  description: string
  parcels: readonly { occurredOn: LocalDate; amountCents: Cents }[]
}

/** Transferência entre contas: o valor é positivo, sai de `from` e entra em `to`. */
export interface TransferInput {
  fromAccountId: string
  toAccountId: string
  amountCents: Cents
  occurredOn: LocalDate
  description: string
}

/** Só o necessário para somar o saldo de cada conta. */
export interface AmountRow {
  accountId: string
  amountCents: Cents
}

export type { TransactionInput }

/** Uma importação que trouxe lançamentos novos (histórico e "Desfazer"). */
export interface ImportRecord {
  id: string
  accountId: string
  format: ImportFormat
  firstDate: LocalDate
  lastDate: LocalDate
  rowsTotal: number
  rowsInserted: number
  createdAt: string
}

/** Linha pronta para gravar: o core já leu, calculou o hash e sugeriu a categoria. */
export interface ImportRowInput {
  occurredOn: LocalDate
  amountCents: Cents
  description: string
  importHash: string
  categoryId: string | null
}

export interface ImportOutcome {
  /** null quando nada era novo (nenhum registro de importação é criado). */
  importId: string | null
  inserted: number
  existing: number
}

/** Confirmação de um item da fila de revisão; pattern é a chave da regra (core). */
export interface ReviewConfirmation {
  id: string
  categoryId: string | null
  pattern: string | null
}

export interface RuleLesson {
  pattern: string
  categoryId: string
}

export interface CategoryRule {
  id: string
  pattern: string
  categoryId: string
  hits: number
  updatedAt: string
}

export interface Tag {
  id: string
  name: string
}

/** "Fulano me deve" (ADR 0016): parte de um gasto que alguém vai devolver. */
export interface Reimbursement {
  id: string
  expenseTransactionId: string
  debtorName: string
  amountCents: Cents
  /** null = ainda em aberto. */
  settledOn: LocalDate | null
  /** A entrada que quitou; null = em aberto ou recebido fora do app. */
  settledTransactionId: string | null
  createdAt: string
}

export interface ReimbursementInput {
  expenseTransactionId: string
  debtorName: string
  amountCents: Cents
}

/**
 * Desejo guardado na geladeira (ADR 0026). O nome fica só no banco, no app e
 * no chat da própria pessoa: nunca vai à IA, a aviso ou a log.
 */
export interface Wish {
  id: string
  title: string
  amountCents: Cents
  /** Como pretende pagar; null = não disse. */
  installmentCount: number | null
  accountId: string | null
  status: WishStatus
  /** Dia em que a Preguiça pergunta (Belém). */
  remindOn: LocalDate
  /** Dia da decisão (Belém); null = ainda aberto. */
  decidedOn: LocalDate | null
  createdAt: string
}

export interface WishInput {
  title: string
  amountCents: Cents
  installmentCount: number | null
  accountId: string | null
}

/**
 * Decisão sobre uma série (ADR 0027), com a chave em texto: o gateway troca
 * pelo hash antes de gravar. Âncora só na conta do ano confirmada.
 */
export interface SeriesDecisionInput {
  seriesKey: string
  cadence: Cadence
  status: SeriesStatus
  anchorOn: LocalDate | null
  amountCents: Cents | null
  transactionId: string | null
}

/** A chave Pix da própria pessoa, para o "Cobrar" (ADR 0028). Já normalizada. */
export interface PixProfile {
  key: string
  /** Nome que aparece no Pix (até 25, sem acento). */
  name: string
  /** Cidade (até 15, sem acento). */
  city: string
}

/** Para onde vai a sobra (ADR 0028). */
export interface Goal {
  id: string
  name: string
  targetCents: Cents | null
  archived: boolean
}

/** A sobra de um mês anotada numa meta: uma por mês. */
export interface GoalAllocation {
  id: string
  goalId: string
  /** O mês em que a sobra foi anotada (o fechamento de novembro anota em dezembro). */
  month: YearMonth
  amountCents: Cents
}

/** O foco do mês (regra própria do Pirarucu). */
export interface MonthFocus {
  id: string
  month: YearMonth
  categoryId: string
  maxCount: number
}

/** Recebido por um lançamento de entrada, ou fora do app (dinheiro na mão) numa data. */
export type ReimbursementSettlement = { transactionId: string } | { on: LocalDate }

/**
 * Aviso de um vigia (ADR 0009). O payload chega cru: quem mostra valida com o
 * schema do core, na tela de avisos (carregada sob demanda, com o Zod).
 */
export interface AlertRecord {
  id: string
  monitorKey: MonitorKey
  payload: unknown
  createdAt: string
  /** null = ainda não lido. */
  readAt: string | null
}

/** Onde o aviso chega: sempre no app; com 'telegram', também no chat vinculado. */
export type MonitorChannel = 'telegram' | 'app'

/** Vigia embutido, para ligar e desligar nos Ajustes. */
export interface MonitorSetting {
  id: string
  monitorKey: MonitorKey
  enabled: boolean
  channel: MonitorChannel
}

/** Vínculo com o bot do Telegram (ADR 0018). O link de vínculo só aparece na hora em que é gerado. */
export type TelegramLinkStatus =
  | { state: 'unlinked' }
  | {
      state: 'linked'
      linkedAt: string
      /** Horário de silêncio dos avisos, "HH:MM" em Belém (fatia 7b). */
      quietStart: string
      quietEnd: string
    }
