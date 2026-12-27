import type { EntryDraft } from '@financas/app-data/entry/entryDraft.ts'
import { draftOf } from '@financas/app-data/entry/entryDraft.ts'
import type { Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { useCallback } from 'react'

import { useSheet } from '../../ui/Sheet.tsx'
import { EntryForm } from './EntryForm.tsx'

/** Abre a folha de lançar: em branco, a partir de algo, ou para editar. */
export function useOpenEntry() {
  const { open } = useSheet()
  return useCallback(
    (
      options: {
        start?: Partial<EntryDraft>
        editing?: Transaction
        onSaved?: (id: string | null) => void
      } = {},
    ) => {
      const { editing } = options
      const start = editing === undefined ? options.start : draftOf(editing)
      open({
        title: editing === undefined ? 'Novo lançamento' : 'Editar',
        bare: true,
        body: (
          <EntryForm
            {...(start !== undefined && { start })}
            {...(options.onSaved !== undefined && { onSaved: options.onSaved })}
            {...(editing !== undefined && { editing })}
          />
        ),
      })
    },
    [open],
  )
}
