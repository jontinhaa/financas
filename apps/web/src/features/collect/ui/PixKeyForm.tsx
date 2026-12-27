import { pixKeyTypeOf, PIX_CITY_MAX, PIX_NAME_MAX, type PixKeyType } from '@financas/core'
import { useId, useState } from 'react'

import { Button } from '../../../components/ui/button.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { NativeSelect } from '../../../components/ui/select.tsx'
import { useOnline } from '../../../lib/useOnline.ts'
import type { LedgerErrorCode } from '@financas/app-data/ledger/domain/errors.ts'
import type { PixProfile } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { LedgerError } from '../../ledger/ui/LedgerError.tsx'
import {
  checkPixForm,
  PIX_KEY_OPTIONS,
  type PixFormErrors,
} from '@financas/app-data/collect/domain/pixForm.ts'

/**
 * A chave Pix da própria pessoa (ADR 0028). Grava no perfil, já normalizada.
 * Avisa que a chave, o nome e a cidade vão dentro do código para quem recebe.
 */
export function PixKeyForm({
  initial,
  submitLabel,
  onSaved,
  onCancel,
}: {
  initial: PixProfile | null
  submitLabel: string
  onSaved: (profile: PixProfile) => void
  onCancel?: () => void
}) {
  const gateway = useLedgerGateway()
  const online = useOnline()
  const id = useId()
  const [type, setType] = useState<PixKeyType>(
    (initial === null ? null : pixKeyTypeOf(initial.key)) ?? 'evp',
  )
  const [key, setKey] = useState(initial?.key ?? '')
  const [name, setName] = useState(initial?.name ?? '')
  const [city, setCity] = useState(initial?.city ?? '')
  const [errors, setErrors] = useState<PixFormErrors>({})
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  const hint = PIX_KEY_OPTIONS.find((o) => o.type === type)?.hint

  async function save() {
    const checked = checkPixForm({ type, key, name, city })
    if (!checked.ok) {
      setErrors(checked.errors)
      return
    }
    setErrors({})
    setError(null)
    setPending(true)
    const result = await gateway.setPixProfile(checked.profile)
    setPending(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    onSaved(checked.profile)
  }

  const field = (name: 'key' | 'name' | 'city') => ({
    'aria-invalid': errors[name] !== undefined,
    'aria-describedby': errors[name] === undefined ? undefined : `${id}-${name}-erro`,
  })
  const fieldError = (name: 'key' | 'name' | 'city') =>
    errors[name] === undefined ? null : (
      <p id={`${id}-${name}-erro`} className="text-sm text-destructive">
        {errors[name]}
      </p>
    )

  return (
    <form
      className="flex w-full flex-col gap-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <p className="text-sm text-muted-foreground">
        A chave, o nome e a cidade vão dentro do código para quem você cobrar. Se não quiser mostrar
        CPF ou celular, use a chave aleatória ou o e-mail.
      </p>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-tipo`} className="text-sm font-medium">
          Tipo da chave
        </label>
        <NativeSelect
          id={`${id}-tipo`}
          value={type}
          onChange={(e) => {
            const next = PIX_KEY_OPTIONS.find((o) => o.type === e.target.value)
            if (next !== undefined) setType(next.type)
          }}
        >
          {PIX_KEY_OPTIONS.map((o) => (
            <option key={o.type} value={o.type}>
              {o.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-chave`} className="text-sm font-medium">
          Chave Pix
        </label>
        <Input
          id={`${id}-chave`}
          value={key}
          autoComplete="off"
          inputMode={
            // CNPJ pode ter letras (Receita, 2026): teclado de texto.
            type === 'email'
              ? 'email'
              : type === 'phone'
                ? 'tel'
                : type === 'cpf'
                  ? 'numeric'
                  : 'text'
          }
          {...field('key')}
          onChange={(e) => {
            setKey(e.target.value)
          }}
        />
        {hint !== undefined && <p className="text-sm text-muted-foreground">{hint}</p>}
        {fieldError('key')}
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-nome`} className="text-sm font-medium">
          Nome que aparece no Pix
        </label>
        <Input
          id={`${id}-nome`}
          value={name}
          maxLength={PIX_NAME_MAX + 10}
          autoComplete="name"
          {...field('name')}
          onChange={(e) => {
            setName(e.target.value)
          }}
        />
        {fieldError('name')}
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-cidade`} className="text-sm font-medium">
          Cidade
        </label>
        <Input
          id={`${id}-cidade`}
          value={city}
          maxLength={PIX_CITY_MAX + 10}
          autoComplete="address-level2"
          {...field('city')}
          onChange={(e) => {
            setCity(e.target.value)
          }}
        />
        {fieldError('city')}
      </div>
      <LedgerError code={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending || !online}>
          {pending ? 'Salvando…' : submitLabel}
        </Button>
        {onCancel !== undefined && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancelar
          </Button>
        )}
      </div>
    </form>
  )
}
