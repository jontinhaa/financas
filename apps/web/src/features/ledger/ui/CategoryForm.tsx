import { CATEGORY_NAME_MAX_LENGTH, type TransactionKind } from '@financas/core'
import { useRef } from 'react'

import { FormField } from '../../../components/form-field.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { NativeSelect } from '../../../components/ui/select.tsx'
import { formValues, useSubmitForm } from '../../../lib/form.ts'
import { useOnline } from '../../../lib/useOnline.ts'
import type { LedgerErrorCode, LedgerResult } from '@financas/app-data/ledger/domain/errors.ts'
import { categoryFormSchema } from '@financas/app-data/ledger/domain/schemas.ts'
import type { Category, CategoryInput } from '@financas/app-data/ledger/domain/types.ts'
import { LedgerError } from './LedgerError.tsx'

/**
 * Criar ou editar uma categoria. O tipo vem da aba (gasto ou receita) e não
 * muda na edição. `parents`: categorias principais que podem ser a mãe.
 */
export function CategoryForm({
  kind,
  initial,
  parents,
  hasChildren = false,
  onSubmit,
  onCancel,
}: {
  kind: TransactionKind
  initial?: Category
  parents: readonly Category[]
  hasChildren?: boolean
  onSubmit: (input: CategoryInput) => Promise<LedgerResult<unknown>>
  onCancel: () => void
}) {
  const formRef = useRef<HTMLFormElement>(null)
  const online = useOnline()
  const form = useSubmitForm<typeof categoryFormSchema, LedgerErrorCode>(
    categoryFormSchema,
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
        void form.submit({ ...formValues(e.currentTarget), kind })
      }}
    >
      <LedgerError code={form.formError} />
      <FormField label="Nome" error={form.errors.name}>
        {(control) => (
          <Input
            {...control}
            name="name"
            defaultValue={initial?.name ?? ''}
            maxLength={CATEGORY_NAME_MAX_LENGTH}
            autoComplete="off"
          />
        )}
      </FormField>
      <FormField
        label="Dentro de"
        error={form.errors.parentId}
        hint={
          hasChildren
            ? 'Ela tem subcategorias, então fica como principal.'
            : 'Opcional. Ex.: Delivery dentro de Alimentação.'
        }
      >
        {(control) =>
          hasChildren ? (
            <>
              <NativeSelect {...control} disabled defaultValue="">
                <option value="">Nenhuma (categoria principal)</option>
              </NativeSelect>
              <input type="hidden" name="parentId" value="" />
            </>
          ) : (
            <NativeSelect {...control} name="parentId" defaultValue={initial?.parentId ?? ''}>
              <option value="">Nenhuma (categoria principal)</option>
              {parents.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          )
        }
      </FormField>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={form.pending || !online}>
          {form.pending ? 'Salvando…' : initial === undefined ? 'Criar categoria' : 'Salvar'}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}
