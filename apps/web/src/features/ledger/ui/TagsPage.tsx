import { TAG_NAME_MAX_LENGTH } from '@financas/core'
import { useCallback, useRef, useState } from 'react'

import { FormField } from '../../../components/form-field.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent } from '../../../components/ui/card.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { useOnline } from '../../../lib/useOnline.ts'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import type { LedgerErrorCode } from '@financas/app-data/ledger/domain/errors.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { BackLink } from './BackLink.tsx'
import { ConfirmAction } from './ConfirmAction.tsx'
import { LedgerError } from './LedgerError.tsx'
import { LedgerGate } from './LedgerGate.tsx'
import { PageHeader } from './PageHeader.tsx'

export function TagsPage() {
  return (
    <div className="flex flex-col gap-4">
      <BackLink to={PATHS.categories} label="Categorias" />
      <PageHeader
        title="Tags"
        description="Marcam lançamentos de categorias diferentes, como “viagem” ou “reforma”."
      />
      <LedgerGate>
        <Tags />
      </LedgerGate>
    </div>
  )
}

function Tags() {
  const gateway = useLedgerGateway()
  const { tags, reload } = useLedgerData()
  const online = useOnline()
  const inputRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  // Ao excluir, a linha some: o foco vai para o aviso. Ao criar, fica no campo.
  const focusNotice = useCallback((el: HTMLDivElement | null) => {
    if (el !== null && document.activeElement !== inputRef.current) el.focus()
  }, [])

  async function create() {
    const clean = name.trim()
    if (clean === '') return
    setPending(true)
    setError(null)
    setNotice(null)
    const result = await gateway.createTag(clean)
    setPending(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setName('')
    setNotice(`Tag “${result.value.name}” criada.`)
    reload()
    inputRef.current?.focus()
  }

  return (
    <>
      <Card>
        <CardContent className="pt-6">
          <form
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={(e) => {
              e.preventDefault()
              void create()
            }}
          >
            <FormField label="Nova tag" className="flex-1">
              {(control) => (
                <Input
                  {...control}
                  ref={inputRef}
                  value={name}
                  maxLength={TAG_NAME_MAX_LENGTH}
                  autoComplete="off"
                  placeholder="Ex.: viagem"
                  onChange={(e) => {
                    setName(e.target.value)
                  }}
                />
              )}
            </FormField>
            <div>
              <Button type="submit" disabled={pending || !online || name.trim() === ''}>
                {pending ? 'Criando…' : 'Criar tag'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {notice !== null && (
        <Alert ref={focusNotice} tabIndex={-1} className="focus:outline-none">
          {notice}
        </Alert>
      )}
      <LedgerError code={error} />

      {tags.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhuma tag ainda. Também dá para criar direto no lançamento.
        </p>
      ) : (
        <Card>
          <ul className="flex flex-col divide-y">
            {tags.map((tag) => (
              <li key={tag.id} className="flex flex-col gap-2 px-4 py-3">
                <span className="font-medium break-words">{tag.name}</span>
                <div>
                  <ConfirmAction
                    label="Excluir"
                    accessibleLabel={`Excluir a tag “${tag.name}”`}
                    question={`Excluir a tag “${tag.name}”? Ela sai de todos os lançamentos; os lançamentos ficam.`}
                    confirmLabel="Excluir tag"
                    onConfirm={async () => {
                      setError(null)
                      setNotice(null)
                      const result = await gateway.deleteTag(tag.id)
                      if (result.ok) setNotice(`Tag “${tag.name}” excluída.`)
                      else setError(result.error)
                      reload()
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  )
}
