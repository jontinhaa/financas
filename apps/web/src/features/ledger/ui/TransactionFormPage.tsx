import {
  DESCRIPTION_MAX_LENGTH,
  kindOfAmount,
  monthOf,
  toLocalDate,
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
import { centsToInput } from '../../../lib/format.ts'
import { formValues, useSubmitForm } from '../../../lib/form.ts'
import { useLoad } from '../../../lib/useLoad.ts'
import { useOnline } from '../../../lib/useOnline.ts'
import { PATHS, transactionsPath } from '../../auth/domain/authStep.ts'
import { buildCategoryTree, categoryLabel, selectableCategories } from '../domain/categoryTree.ts'
import type { LedgerGateway } from '../data/ledgerGateway.ts'
import type { LedgerErrorCode, LedgerResult } from '../domain/errors.ts'
import { followUpOfEdit } from '../domain/reviewOnEdit.ts'
import { transactionFormSchema } from '../domain/schemas.ts'
import type { Transaction, TransactionInput } from '../domain/types.ts'
import { useLedgerData, useLedgerGateway } from '../session/useLedger.ts'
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
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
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
            onSubmit={async (input, tagIds) => {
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
  return (
    <Frame title="Editar lançamento">
      <Card>
        <CardContent className="flex flex-col gap-6 pt-6">
          <TransactionForm
            initial={transaction}
            submitLabel="Salvar"
            onSubmit={async (input, tagIds) => {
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
            <ConfirmAction
              label="Excluir lançamento"
              question={`Excluir “${transaction.description}”? Não tem volta.`}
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
          </div>
        </CardContent>
      </Card>
    </Frame>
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
  onSubmit: (input: TransactionInput, tagIds: string[]) => Promise<LedgerResult<unknown>>
}) {
  const { accounts, categories } = useLedgerData()
  const online = useOnline()
  const formRef = useRef<HTMLFormElement>(null)
  const [tagIds, setTagIds] = useState<string[]>(initial?.tagIds ?? [])
  const form = useSubmitForm<typeof transactionFormSchema, LedgerErrorCode>(
    transactionFormSchema,
    (input) => onSubmit(input, tagIds),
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
          />
        )}
      </FormField>
      <FormField label="Conta" error={form.errors.accountId}>
        {(control) => (
          <NativeSelect
            {...control}
            name="accountId"
            defaultValue={initial?.accountId ?? accountOptions[0]?.id ?? ''}
          >
            {accountOptions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.archivedAt === null ? a.name : `${a.name} (arquivada)`}
              </option>
            ))}
          </NativeSelect>
        )}
      </FormField>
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
