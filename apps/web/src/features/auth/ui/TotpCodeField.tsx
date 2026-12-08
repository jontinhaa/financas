import { FormField } from '../../../components/form-field.tsx'
import { Input } from '../../../components/ui/input.tsx'

/** Campo do código de 6 dígitos. autocomplete="one-time-code" deixa o celular sugerir. */
export function TotpCodeField({
  error,
  label = 'Código do app autenticador',
}: {
  error?: string | undefined
  label?: string
}) {
  return (
    <FormField label={label} error={error}>
      {(control) => (
        <Input
          {...control}
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          className="text-center text-lg tracking-[0.3em] tabular-nums"
        />
      )}
    </FormField>
  )
}
