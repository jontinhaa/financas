import { ACCOUNT_KINDS, ACCOUNT_NAME_MAX_LENGTH } from '@financas/core'
import { useRef, useState } from 'react'

import { FormField } from '../../../components/form-field.tsx'
import { MoneyInput } from '../../../components/money-input.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { NativeSelect } from '../../../components/ui/select.tsx'
import { centsToInput } from '@financas/app-data/lib/format.ts'
import { formValues, useSubmitForm } from '../../../lib/form.ts'
import { useOnline } from '../../../lib/useOnline.ts'
import type { LedgerErrorCode, LedgerResult } from '@financas/app-data/ledger/domain/errors.ts'
import { ACCOUNT_KIND_LABELS } from '@financas/app-data/ledger/domain/labels.ts'
import { accountFormSchema } from '@financas/app-data/ledger/domain/schemas.ts'
import type { Account, AccountInput, AccountKind } from '@financas/app-data/ledger/domain/types.ts'
import { LedgerError } from './LedgerError.tsx'

/** Criar ou editar uma conta. `initial` presente = edição. */
export function AccountForm({
  initial,
  onSubmit,
  onCancel,
}: {
  initial?: Account
  onSubmit: (input: AccountInput) => Promise<LedgerResult<unknown>>
  onCancel: () => void
}) {
  const formRef = useRef<HTMLFormElement>(null)
  const online = useOnline()
  const [kind, setKind] = useState<AccountKind>(initial?.kind ?? 'checking')
  const isCard = kind === 'credit_card'
  const form = useSubmitForm<typeof accountFormSchema, LedgerErrorCode>(
    accountFormSchema,
    onSubmit,
    formRef,
  )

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
      <FormField
        label="Nome"
        error={form.errors.name}
        hint="Ex.: Inter, Itaú, Carteira. Não coloque número de cartão ou de conta."
      >
        {(control) => (
          <Input
            {...control}
            name="name"
            defaultValue={initial?.name ?? ''}
            maxLength={ACCOUNT_NAME_MAX_LENGTH}
            autoComplete="off"
          />
        )}
      </FormField>
      <FormField label="Tipo" error={form.errors.kind}>
        {(control) => (
          <NativeSelect
            {...control}
            name="kind"
            value={kind}
            onChange={(e) => {
              const next = ACCOUNT_KINDS.find((k) => k === e.target.value)
              if (next !== undefined) setKind(next)
            }}
          >
            {ACCOUNT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {ACCOUNT_KIND_LABELS[kind]}
              </option>
            ))}
          </NativeSelect>
        )}
      </FormField>
      {isCard && <CardFields initial={initial} errors={form.errors} />}
      <FormField
        label={isCard ? 'Fatura em aberto antes do app' : 'Saldo inicial'}
        error={form.errors.openingBalance}
        hint={
          isCard
            ? 'Quanto você já devia no cartão antes de lançar aqui (ex.: 350,00). Entra como dívida e é quitado primeiro. Em branco se começa zerado.'
            : 'Quanto havia na conta antes do primeiro lançamento aqui. Se começa no vermelho, use o sinal de menos.'
        }
      >
        {(control) => (
          <MoneyInput
            {...control}
            allowNegative={!isCard}
            name="openingBalance"
            placeholder="0,00"
            defaultValue={
              initial === undefined || initial.openingBalanceCents === 0
                ? ''
                : centsToInput(
                    // No cartão, a dívida aparece sem o sinal (ver accountFormSchema).
                    initial.kind === 'credit_card'
                      ? Math.abs(initial.openingBalanceCents)
                      : initial.openingBalanceCents,
                  )
            }
          />
        )}
      </FormField>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={form.pending || !online}>
          {form.pending ? 'Salvando…' : initial === undefined ? 'Criar conta' : 'Salvar'}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1)

/** Fechamento, vencimento e limite: só em conta cartão (ADR 0015). */
function CardFields({
  initial,
  errors,
}: {
  initial: Account | undefined
  errors: Record<string, string>
}) {
  const card = initial?.card ?? null
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField
          label="Dia do fechamento"
          error={errors.closingDay}
          hint="Compra a partir desse dia vai para a fatura seguinte."
        >
          {(control) => (
            <NativeSelect
              {...control}
              name="closingDay"
              defaultValue={card === null ? '' : String(card.closingDay)}
            >
              <option value="">Escolha</option>
              {DAYS.map((d) => (
                <option key={d} value={d}>
                  Dia {d}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
        <FormField label="Dia do vencimento" error={errors.dueDay}>
          {(control) => (
            <NativeSelect
              {...control}
              name="dueDay"
              defaultValue={card === null ? '' : String(card.dueDay)}
            >
              <option value="">Escolha</option>
              {DAYS.map((d) => (
                <option key={d} value={d}>
                  Dia {d}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
      </div>
      {card !== null && (
        <p className="text-sm text-muted-foreground">
          Mudar o fechamento recalcula a fatura das compras antigas também.
        </p>
      )}
      <FormField
        label="Limite (opcional)"
        error={errors.limit}
        hint="Deixe vazio se não quiser acompanhar."
      >
        {(control) => (
          <MoneyInput
            {...control}
            name="limit"
            placeholder="0,00"
            defaultValue={card?.limitCents == null ? '' : centsToInput(card.limitCents)}
          />
        )}
      </FormField>
    </>
  )
}
