import type { ComponentProps } from 'react'

import { Input } from './ui/input.tsx'

/**
 * Campo de valor em reais. Texto livre ("32", "32,50", "1.234,56"): quem
 * converte para centavos é o parseBRL do core, na validação do formulário.
 * inputMode decimal abre o teclado numérico com vírgula no celular. Esse
 * teclado do iPhone não tem a tecla de menos: com `allowNegative` (saldo
 * inicial no vermelho) o campo abre o teclado comum.
 */
export function MoneyInput({
  allowNegative = false,
  ...props
}: Omit<ComponentProps<'input'>, 'type' | 'inputMode'> & { allowNegative?: boolean }) {
  return (
    <div className="relative">
      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-base text-muted-foreground"
      >
        R$
      </span>
      <Input
        {...props}
        type="text"
        inputMode={allowNegative ? 'text' : 'decimal'}
        autoComplete="off"
        className="pl-10 tabular-nums"
      />
    </div>
  )
}
