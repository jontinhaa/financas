import { formatBRL, formatSignedBRL } from '@financas/app-data/lib/format.ts'
import type { Cents } from '@financas/core'

import { StyleSheet } from 'react-native'

import { HIDDEN_MONEY, useValuesHidden } from '../lib/privacy.ts'
import { type, type TypeName } from '../theme/tokens.ts'
import { Txt, type TxtProps } from './Txt.tsx'

/** "R$ 1.234,56" em três partes, para o R$ e os centavos ficarem menores. */
export function moneyParts(cents: Cents): {
  sign: string
  symbol: string
  whole: string
  cents: string
} {
  const text = formatBRL(cents)
  const match = /^(\u2212?)(R\$)\s?([\d.]+)(,\d{2})$/u.exec(text)
  if (match === null) return { sign: '', symbol: '', whole: text, cents: '' }
  const [, sign = '', symbol = '', whole = '', rest = ''] = match
  return { sign, symbol, whole, cents: rest }
}

/** Valor em destaque. O leitor de tela lê o número inteiro, de uma vez. */
export function BigMoney({ cents, as = 'number' }: { cents: Cents; as?: TypeName }) {
  const hidden = useValuesHidden()
  const parts = hidden
    ? { sign: '', symbol: 'R$', whole: HIDDEN_MONEY.slice(3), cents: '' }
    : moneyParts(cents)
  const small = {
    fontSize: Math.round(type[as].fontSize * 0.56),
    letterSpacing: 0,
    fontWeight: 600 as const,
  }
  return (
    <Txt
      as={as}
      tabular
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.7}
      accessibilityLabel={formatBRL(cents)}
    >
      {parts.sign}
      <Txt as={as} tone="sub" style={small}>
        {parts.symbol}{' '}
      </Txt>
      {hidden ? (
        // No tamanho do "R$": do tamanho do número, as bolinhas flutuavam acima dele.
        <Txt as={as} style={[small, styles.dots]}>
          {parts.whole}
        </Txt>
      ) : (
        parts.whole
      )}
      <Txt as={as} tone="sub" style={small}>
        {parts.cents}
      </Txt>
    </Txt>
  )
}

const styles = StyleSheet.create({ dots: { letterSpacing: 3 } })

/** Valor de linha: entrada com + e verde, saída com o sinal de menos. */
export function RowMoney({ cents, ...props }: { cents: Cents } & TxtProps) {
  return (
    <Txt as="bodyMedium" tabular numberOfLines={1} tone={cents > 0 ? 'income' : 'ink'} {...props}>
      {formatSignedBRL(cents)}
    </Txt>
  )
}
