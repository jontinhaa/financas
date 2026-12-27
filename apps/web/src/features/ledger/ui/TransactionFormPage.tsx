import {
  DESCRIPTION_MAX_LENGTH,
  installmentSchedule,
  isLocalDate,
  kindOfAmount,
  MAX_CARD_INSTALLMENTS,
  monthOf,
  parseBRL,
  toLocalDate,
  type Installment,
  type TransactionKind,
} from '@financas/core'
import { ChevronLeft } from 'lucide-react'
import { useCallback, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { FormField } from '../../../components/form-field.tsx'
import { MoneyInput } from '../../../components/money-input.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent } from '../../../components/ui/card.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { NativeSelect } from '../../../components/ui/select.tsx'
import { centsToInput, formatBRL, formatNumericDay } from '@financas/app-data/lib/format.ts'
import { formValues, useSubmitForm } from '../../../lib/form.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { useOnline } from '../../../lib/useOnline.ts'
import { PATHS, transactionsPath } from '@financas/app-data/auth/domain/authStep.ts'
import { installmentsPreview, statementTitle } from '@financas/app-data/card/domain/cardText.ts'
import { ReimbursementSection } from '../../dashboard/ui/ReimbursementSection.tsx'
import {
  buildCategoryTree,
  categoryLabel,
  selectableCategories,
} from '@financas/app-data/ledger/domain/categoryTree.ts'
import type { LedgerGateway } from '@financas/app-data/ledger/data/ledgerGateway.ts'
import {
  fail,
  type LedgerErrorCode,
  type LedgerResult,
} from '@financas/app-data/ledger/domain/errors.ts'
import { followUpOfEdit } from '@financas/app-data/ledger/domain/reviewOnEdit.ts'
import { newTransactionFormSchema } from '@financas/app-data/ledger/domain/schemas.ts'
import type {
  Account,
  Transaction,
  TransactionInput,
} from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { ConfirmAction } from './ConfirmAction.tsx'
import { KindToggle } from './KindToggle.tsx'
import { LedgerError } from './LedgerError.tsx'
import { LedgerGate } from './LedgerGate.tsx'
import { TagPicker } from './TagPicker.tsx'
import type { TransactionsFlash } from './TransactionsPage.tsx'

export function NewTransactionPage() {
  return (
    <LedgerGate>
      <NewTransaction />
    </LedgerGate>
  )
}

export function EditTransactionPage() {
  return (
    <LedgerGate>
      <EditTransaction />
    </LedgerGate>
  )
}

function Frame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <Link
        to={PATHS.transactions}
        className="inline-flex min-h-11 items-center gap-1 self-start text-sm text-muted-foreground [@media(hover:hover)_and_(pointer:fine)]:hover:text-foreground"
      >
        <ChevronLeft aria-hidden className="size-4" />
        Lançamentos
      </Link>
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      {children}
    </div>
  )
}

function NewTransaction() {
  const gateway = useLedgerGateway()
  const navigate = useNavigate()
  const { accounts } = useLedgerData()

  if (!accounts.some((a) => a.archivedAt === null)) {
    return (
      <Frame title="Novo lançamento">
        <Card>
          <CardContent className="flex flex-col items-start gap-3 pt-6">
            <p className="text-sm">
              Antes de lançar, cadastre uma conta: é nela que o valor entra ou sai.
            </p>
            <Button asChild>
              <Link to={PATHS.accounts}>Cadastrar conta</Link>
            </Button>
          </CardContent>
        </Card>
      </Frame>
    )
  }

  return (
    <Frame title="Novo lançamento">
      <Card>
        <CardContent className="pt-6">
          <TransactionForm
            submitLabel="Lançar"
            onSubmit={async ({ input, installments }, tagIds) => {
              if (installments > 1) {
                const card = accounts.find((a) => a.id === input.accountId)?.card ?? null
                if (card === null) return fail('invalid_input')
                const parcels = installmentSchedule({
                  purchasedOn: input.occurredOn,
                  totalCents: input.amountCents,
                  count: installments,
                  cycle: card,
                })
                const created = await gateway.createInstallmentPurchase({
                  accountId: input.accountId,
                  categoryId: input.categoryId,
                  description: input.description,
                  parcels: parcels.map((p) => ({
                    occurredOn: p.occurredOn,
                    amountCents: p.amountCents,
                  })),
                })
                if (!created.ok) return created
                const tagged = await tagInstallments(
                  gateway,
                  input.accountId,
                  created.value,
                  tagIds,
                )
                const state: TransactionsFlash = {
                  flash: tagged ? 'created_installments' : 'created_without_tags',
                }
                void navigate(transactionsPath(monthOf(input.occurredOn)), { state })
                return created
              }
              const result = await gateway.createTransaction(input)
              if (!result.ok) return result
              // O lançamento já existe: se só as tags falharem, não dá para
              // devolver erro (reenviar duplicaria). Avisa na lista.
              let flash: TransactionsFlash['flash'] = 'created'
              if (tagIds.length > 0) {
                const tagged = await gateway.setTransactionTags(result.value.id, tagIds)
                if (!tagged.ok) flash = 'created_without_tags'
              }
              const state: TransactionsFlash = { flash }
              void navigate(transactionsPath(monthOf(input.occurredOn)), { state })
              return result
            }}
          />
        </CardContent>
      </Card>
    </Frame>
  )
}

function EditTransaction() {
  const gateway = useLedgerGateway()
  const navigate = useNavigate()
  const { id = '' } = useParams()
  const load = useCallback(() => gateway.getTransaction(id), [gateway, id])
  const { result, reload } = useLoad(id, load)
  const [deleteError, setDeleteError] = useState<LedgerErrorCode | null>(null)

  if (result === null) {
    return (
      <Frame title="Editar lançamento">
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      </Frame>
    )
  }
  if (!result.ok) {
    return (
      <Frame title="Editar lançamento">
        <div className="flex flex-col items-start gap-3">
          <LedgerError code={result.error} />
          {result.error !== 'not_found' && (
            <Button variant="outline" onClick={reload}>
              Tentar de novo
            </Button>
          )}
        </div>
      </Frame>
    )
  }

  const transaction = result.value
  if (transaction.transferId !== null) {
    return (
      <Frame title="Transferência">
        <TransferDetails transaction={transaction} />
      </Frame>
    )
  }
  const installment = transaction.installment
  return (
    <Frame title="Editar lançamento">
      <Card>
        <CardContent className="flex flex-col gap-6 pt-6">
          {installment !== null && (
            <p className="text-sm">
              Parcela {installment.number} de {installment.count}. Mudar aqui vale só para esta
              parcela.
            </p>
          )}
          <TransactionForm
            initial={transaction}
            submitLabel="Salvar"
            onSubmit={async ({ input }, tagIds) => {
              const saved = await gateway.updateTransaction(transaction.id, input)
              if (!saved.ok) return saved
              if (!sameIds(tagIds, transaction.tagIds)) {
                const tagged = await gateway.setTransactionTags(transaction.id, tagIds)
                if (!tagged.ok) return tagged
              }
              await reviewOnEdit(gateway, transaction, input)
              const state: TransactionsFlash = { flash: 'updated' }
              void navigate(transactionsPath(monthOf(input.occurredOn)), { state })
              return saved
            }}
          />
          <div className="flex flex-col gap-3 border-t pt-4">
            <LedgerError code={deleteError} />
            <div className="flex flex-wrap gap-2">
              <ConfirmAction
                label={installment === null ? 'Excluir lançamento' : 'Excluir esta parcela'}
                question={`Excluir “${transaction.description}”${installment === null ? '' : ` (parcela ${String(installment.number)} de ${String(installment.count)})`}? ${reimbursementNote(transaction.amountCents)}Não tem volta.`}
                confirmLabel="Excluir de vez"
                onConfirm={async () => {
                  setDeleteError(null)
                  const deleted = await gateway.deleteTransaction(transaction.id)
                  if (deleted.ok) {
                    const state: TransactionsFlash = { flash: 'deleted' }
                    void navigate(transactionsPath(monthOf(transaction.occurredOn)), { state })
                  } else {
                    setDeleteError(deleted.error)
                  }
                }}
              />
              {installment !== null && (
                <ConfirmAction
                  label={`Excluir as ${String(installment.count)} parcelas`}
                  question={`Excluir a compra parcelada inteira, com as ${String(installment.count)} parcelas, inclusive as de faturas passadas? ${reimbursementNote(transaction.amountCents)}Não tem volta.`}
                  confirmLabel="Excluir todas"
                  onConfirm={async () => {
                    setDeleteError(null)
                    const deleted = await gateway.deleteInstallmentGroup(installment.groupId)
                    if (deleted.ok) {
                      const state: TransactionsFlash = { flash: 'deleted_installments' }
                      void navigate(transactionsPath(monthOf(transaction.occurredOn)), { state })
                    } else {
                      setDeleteError(deleted.error)
                    }
                  }}
                />
              )}
            </div>
          </div>
        </CardContent>
      </Card>
      {transaction.amountCents < 0 && <ReimbursementSection expense={transaction} />}
    </Frame>
  )
}

/**
 * Tags de uma compra parcelada: entram em todas as parcelas. A compra já
 * existe; se as tags falharem, devolve false e a lista avisa.
 */
async function tagInstallments(
  gateway: LedgerGateway,
  accountId: string,
  groupId: string,
  tagIds: readonly string[],
): Promise<boolean> {
  if (tagIds.length === 0) return true
  const listed = await gateway.listAccountTransactions([accountId])
  if (!listed.ok) return false
  const parcels = listed.value.filter((t) => t.installment?.groupId === groupId)
  for (const parcel of parcels) {
    const tagged = await gateway.setTransactionTags(parcel.id, tagIds)
    if (!tagged.ok) return false
  }
  return true
}

/**
 * Perna de transferência (pagamento de fatura): as duas pontas têm o mesmo
 * valor, então aqui não se edita (o banco recusaria). Dá para excluir: a
 * outra ponta sai junto.
 */
function TransferDetails({ transaction }: { transaction: Transaction }) {
  const gateway = useLedgerGateway()
  const navigate = useNavigate()
  const { accounts } = useLedgerData()
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  const account = accounts.find((a) => a.id === transaction.accountId)
  const leaving = transaction.amountCents < 0
  return (
    <Card>
      <CardContent className="flex flex-col gap-4 pt-6">
        <dl className="flex flex-col gap-2 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Descrição</dt>
            <dd className="text-right font-medium">{transaction.description}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">{leaving ? 'Saiu de' : 'Entrou em'}</dt>
            <dd className="text-right">{account?.name ?? 'Conta'}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Valor</dt>
            <dd className="font-medium tabular-nums">
              {formatBRL(Math.abs(transaction.amountCents))}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Data</dt>
            <dd>{formatNumericDay(transaction.occurredOn)}</dd>
          </div>
        </dl>
        <p className="text-sm text-muted-foreground">
          Transferência não conta como gasto nem receita: só muda o dinheiro de conta. Para corrigir
          o valor ou a data, exclua e registre de novo.
        </p>
        <LedgerError code={error} />
        <div>
          <ConfirmAction
            label="Excluir transferência"
            question="Excluir a transferência? As duas pontas saem juntas, e não tem volta."
            confirmLabel="Excluir de vez"
            onConfirm={async () => {
              setError(null)
              const deleted = await gateway.deleteTransaction(transaction.id)
              if (deleted.ok) {
                const state: TransactionsFlash = { flash: 'deleted' }
                void navigate(transactionsPath(monthOf(transaction.occurredOn)), { state })
              } else {
                setError(deleted.error)
              }
            }}
          />
        </div>
      </CardContent>
    </Card>
  )
}

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id))

/**
 * Editar um importado também revisa (pendente) ou corrige a regra (já
 * revisado). Se isso falhar, a edição já valeu: só não aprende desta vez.
 */
async function reviewOnEdit(gateway: LedgerGateway, before: Transaction, after: TransactionInput) {
  const followUp = followUpOfEdit(before, after)
  if (followUp.kind === 'confirm') await gateway.confirmReview([followUp.confirmation])
  if (followUp.kind === 'learn') await gateway.learnRules([followUp.lesson])
}

function TransactionForm({
  initial,
  submitLabel,
  onSubmit,
}: {
  initial?: Transaction
  submitLabel: string
  onSubmit: (
    values: { input: TransactionInput; installments: number },
    tagIds: string[],
  ) => Promise<LedgerResult<unknown>>
}) {
  const { accounts, categories } = useLedgerData()
  const online = useOnline()
  const formRef = useRef<HTMLFormElement>(null)
  const [tagIds, setTagIds] = useState<string[]>(initial?.tagIds ?? [])
  const form = useSubmitForm<typeof newTransactionFormSchema, LedgerErrorCode>(
    newTransactionFormSchema,
    (values) => onSubmit(values, tagIds),
    formRef,
  )
  const [kind, setKind] = useState<TransactionKind>(
    initial === undefined ? 'expense' : kindOfAmount(initial.amountCents),
  )
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? '')

  // A conta e a categoria atuais entram na lista mesmo arquivadas: editar o
  // valor não pode trocar a conta sem a pessoa ver.
  const accountOptions = accounts.filter(
    (a) => a.archivedAt === null || a.id === initial?.accountId,
  )
  const [accountId, setAccountId] = useState(initial?.accountId ?? accountOptions[0]?.id ?? '')
  // Só ao lançar (não ao editar uma parcela), só gasto e só em conta cartão.
  const card = accounts.find((a) => a.id === accountId)?.card ?? null
  const canSplit = initial === undefined && kind === 'expense' && card !== null
  const [installments, setInstallments] = useState('1')
  const [amountText, setAmountText] = useState('')
  const [dateText, setDateText] = useState(initial?.occurredOn ?? toLocalDate(new Date()))
  const usable = selectableCategories(categories, initial?.categoryId ?? null)
  const categoryOptions = buildCategoryTree(usable, kind).flatMap(({ category, children }) => [
    category,
    ...children,
  ])

  return (
    <form
      ref={formRef}
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void form.submit(formValues(e.currentTarget))
      }}
    >
      <LedgerError code={form.formError} />
      <KindToggle
        name="kind"
        value={kind}
        onChange={(next) => {
          setKind(next)
          // Categoria de gasto não serve para receita (e vice-versa).
          if (categories.find((c) => c.id === categoryId)?.kind !== next) setCategoryId('')
        }}
      />
      <FormField label="Valor" error={form.errors.amount}>
        {(control) => (
          <MoneyInput
            {...control}
            name="amount"
            placeholder="0,00"
            defaultValue={initial === undefined ? '' : centsToInput(Math.abs(initial.amountCents))}
            onChange={(e) => {
              setAmountText(e.target.value)
            }}
          />
        )}
      </FormField>
      <FormField label="Descrição" error={form.errors.description}>
        {(control) => (
          <Input
            {...control}
            name="description"
            defaultValue={initial?.description ?? ''}
            maxLength={DESCRIPTION_MAX_LENGTH}
            autoComplete="off"
            placeholder={kind === 'expense' ? 'Ex.: almoço' : 'Ex.: salário'}
          />
        )}
      </FormField>
      <FormField label="Data" error={form.errors.occurredOn}>
        {(control) => (
          <Input
            {...control}
            type="date"
            name="occurredOn"
            defaultValue={initial?.occurredOn ?? toLocalDate(new Date())}
            onChange={(e) => {
              setDateText(e.target.value)
            }}
          />
        )}
      </FormField>
      <FormField label="Conta" error={form.errors.accountId}>
        {(control) => (
          <NativeSelect
            {...control}
            name="accountId"
            value={accountId}
            onChange={(e) => {
              setAccountId(e.target.value)
            }}
          >
            {accountOptions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.archivedAt === null ? a.name : `${a.name} (arquivada)`}
              </option>
            ))}
          </NativeSelect>
        )}
      </FormField>
      {canSplit && (
        <FormField
          label="Parcelado em"
          error={form.errors.installments}
          hint={installmentHint(installments, amountText, dateText, card)}
        >
          {(control) => (
            <NativeSelect
              {...control}
              name="installments"
              value={installments}
              onChange={(e) => {
                setInstallments(e.target.value)
              }}
            >
              {INSTALLMENT_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? 'À vista' : `${String(n)}×`}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
      )}
      <FormField label="Categoria" error={form.errors.categoryId}>
        {(control) => (
          <NativeSelect
            {...control}
            name="categoryId"
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value)
            }}
          >
            <option value="">Sem categoria</option>
            {categoryOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {categoryLabel(c, categories)}
              </option>
            ))}
          </NativeSelect>
        )}
      </FormField>
      <TagPicker value={tagIds} onChange={setTagIds} disabled={form.pending} />
      <div>
        <Button type="submit" disabled={form.pending || !online}>
          {form.pending ? 'Salvando…' : submitLabel}
        </Button>
      </div>
    </form>
  )
}

const INSTALLMENT_OPTIONS = Array.from({ length: MAX_CARD_INSTALLMENTS }, (_, i) => i + 1)

/**
 * Prévia das parcelas, calculada pelo core com o que já está digitado:
 * "1ª de R$ 33,34 + 2× de R$ 33,33 · a 1ª na fatura de janeiro de 2027".
 */
function installmentHint(
  installments: string,
  amountText: string,
  dateText: string,
  card: Account['card'],
): string | undefined {
  const count = Number(installments)
  if (card === null || count < 2) return undefined
  const cents = parseBRL(amountText)
  if (cents === null || cents < count || !isLocalDate(dateText)) {
    return 'Digite o valor total da compra: o app divide em parcelas, uma por fatura.'
  }
  let parcels: Installment[]
  try {
    parcels = installmentSchedule({ purchasedOn: dateText, totalCents: -cents, count, cycle: card })
  } catch {
    return undefined
  }
  const first = parcels[0]
  if (first === undefined) return undefined
  return `${installmentsPreview(parcels.map((p) => p.amountCents))} · a 1ª na ${statementTitle(first.statementMonth).toLowerCase()}.`
}

/**
 * Excluir mexe nos reembolsos (ADR 0016): o de um gasto sai junto; a entrada
 * que quitava alguém deixa a dívida em aberto de novo.
 */
function reimbursementNote(amountCents: number): string {
  return amountCents < 0
    ? 'Se alguém te devia parte dele, esse registro sai junto. '
    : 'Se ele quitava o que alguém te devia, essa dívida volta a ficar em aberto. '
}
