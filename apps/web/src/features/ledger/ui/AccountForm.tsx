import { ACCOUNT_KINDS, ACCOUNT_NAME_MAX_LENGTH } from '@financas/core'
import { useRef } from 'react'

import { FormField } from '../../../components/form-field.tsx'
import { MoneyInput } from '../../../components/money-input.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { NativeSelect } from '../../../components/ui/select.tsx'
import { centsToInput } from '../../../lib/format.ts'
import { formValues, useSubmitForm } from '../../../lib/form.ts'
import { useOnline } from '../../../lib/useOnline.ts'
import type { LedgerErrorCode, LedgerResult } from '../domain/errors.ts'
import { ACCOUNT_KIND_LABELS } from '../domain/labels.ts'
import { accountFormSchema } from '../domain/schemas.ts'
import type { Account, AccountInput } from '../domain/types.ts'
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
      <FormField label="Nome" error={form.errors.name} hint="Ex.: Inter, Itaú, Carteira.">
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
          <NativeSelect {...control} name="kind" defaultValue={initial?.kind ?? 'checking'}>
            {ACCOUNT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {ACCOUNT_KIND_LABELS[kind]}
              </option>
            ))}
          </NativeSelect>
        )}
      </FormField>
      <FormField
        label="Saldo inicial"
        error={form.errors.openingBalance}
        hint="Quanto havia na conta antes do primeiro lançamento aqui. Se começa no vermelho, use o sinal de menos."
      >
        {(control) => (
          <MoneyInput
            {...control}
            allowNegative
            name="openingBalance"
            placeholder="0,00"
            defaultValue={
              initial === undefined || initial.openingBalanceCents === 0
                ? ''
                : centsToInput(initial.openingBalanceCents)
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
