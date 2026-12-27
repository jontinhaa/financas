import { MAX_TAGS_PER_TRANSACTION, TAG_NAME_MAX_LENGTH } from '@financas/core'
import { X } from 'lucide-react'
import { useId, useState } from 'react'

import { Button } from '../../../components/ui/button.tsx'
import { Input } from '../../../components/ui/input.tsx'
import type { LedgerErrorCode } from '@financas/app-data/ledger/domain/errors.ts'
import type { Tag } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { LedgerError } from './LedgerError.tsx'

const sameName = (a: string, b: string) =>
  a.toLocaleLowerCase('pt-BR') === b.toLocaleLowerCase('pt-BR')

/**
 * Tags de um lançamento: escolhe das existentes (sugestões do navegador) ou
 * cria na hora digitando um nome novo. Até 10, como no banco.
 */
export function TagPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: readonly string[]
  onChange: (tagIds: string[]) => void
  disabled?: boolean
}) {
  const gateway = useLedgerGateway()
  const { tags, reload } = useLedgerData()
  const id = useId()
  const [text, setText] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  /** Criadas aqui: aparecem mesmo se a recarga da lista de tags falhar. */
  const [created, setCreated] = useState<Tag[]>([])
  const full = value.length >= MAX_TAGS_PER_TRANSACTION
  const known = [...tags, ...created.filter((c) => !tags.some((t) => t.id === c.id))]
  const selected = value
    .map((tagId) => known.find((t) => t.id === tagId))
    .filter((t) => t !== undefined)
  const suggestions = tags.filter((t) => !value.includes(t.id))

  async function add() {
    const name = text.trim()
    if (name === '' || full) return
    setError(null)
    const existing = known.find((t) => sameName(t.name, name))
    if (existing !== undefined) {
      if (!value.includes(existing.id)) onChange([...value, existing.id])
      setText('')
      return
    }
    setPending(true)
    const result = await gateway.createTag(name)
    setPending(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    const tag = result.value
    setCreated((prev) => [...prev, tag])
    onChange([...value, tag.id])
    setText('')
    reload()
  }

  return (
    <fieldset className="flex flex-col gap-1.5" disabled={disabled}>
      <legend className="mb-1.5 text-sm font-medium">Tags</legend>
      {selected.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Tags do lançamento">
          {selected.map((tag) => (
            <li
              key={tag.id}
              className="inline-flex items-center gap-1 rounded-full bg-muted py-0.5 pr-0.5 pl-3 text-sm"
            >
              {tag.name}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                // 32 px de desenho, 44 px de toque (o ::after estende a área).
                className="relative size-8 rounded-full after:absolute after:-inset-1.5 after:content-['']"
                aria-label={`Tirar a tag ${tag.name}`}
                onClick={() => {
                  onChange(value.filter((v) => v !== tag.id))
                }}
              >
                <X aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input
          id={id}
          aria-label="Nova tag"
          aria-describedby={`${id}-dica`}
          list={`${id}-lista`}
          value={text}
          maxLength={TAG_NAME_MAX_LENGTH}
          autoComplete="off"
          placeholder={full ? `Limite de ${MAX_TAGS_PER_TRANSACTION} tags` : 'Ex.: viagem'}
          disabled={full || pending}
          onChange={(e) => {
            setText(e.target.value)
          }}
          onKeyDown={(e) => {
            // Enter põe a tag, em vez de enviar o formulário do lançamento.
            if (e.key === 'Enter') {
              e.preventDefault()
              void add()
            }
          }}
        />
        <datalist id={`${id}-lista`}>
          {suggestions.map((t) => (
            <option key={t.id} value={t.name} />
          ))}
        </datalist>
        <Button
          type="button"
          variant="outline"
          disabled={full || pending || text.trim() === ''}
          onClick={() => void add()}
        >
          {pending ? 'Criando…' : 'Pôr tag'}
        </Button>
      </div>
      <p id={`${id}-dica`} className="text-sm text-muted-foreground">
        Escolha uma da lista ou digite um nome novo. Até {MAX_TAGS_PER_TRANSACTION} por lançamento.
      </p>
      <LedgerError code={error} />
    </fieldset>
  )
}
