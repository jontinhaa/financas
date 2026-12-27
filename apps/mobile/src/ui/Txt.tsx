import { Children, type ReactNode } from 'react'
import { Text, type TextProps, type TextStyle } from 'react-native'

import { maskMoney, maskSpoken, useValuesHidden } from '../lib/privacy.ts'
import { color, type, type TypeName } from '../theme/tokens.ts'

export type TxtProps = TextProps & {
  as?: TypeName
  tone?: keyof typeof color
  /** Algarismos de largura igual: colunas de valores não dançam. */
  tabular?: boolean
  align?: TextStyle['textAlign']
  /** Valor que a pessoa está conferindo agora: aparece mesmo com os outros escondidos. */
  reveal?: boolean
}

/** Até onde a letra grande do Android vale: o que já é grande cresce menos. */
const maxScale = (size: number) => (size > 30 ? 1.2 : size > 19 ? 1.35 : 1.6)

/** Junta os pedaços de texto antes de esconder: "R$ {valor}" chega partido em dois. */
function masked(children: ReactNode): ReactNode {
  if (typeof children === 'string') return maskMoney(children)
  if (!Array.isArray(children)) return children
  const parts = children as ReactNode[]
  return parts.every((part) => typeof part === 'string' || typeof part === 'number')
    ? maskMoney(parts.join(''))
    : Children.map(parts, masked)
}

/** Único texto do app. */
export function Txt({
  as = 'body',
  tone = 'ink',
  tabular,
  align,
  reveal = false,
  style,
  children,
  accessibilityLabel,
  ...props
}: TxtProps) {
  const hidden = useValuesHidden() && !reveal
  const content = hidden ? masked(children) : children
  const label =
    hidden &&
    accessibilityLabel === undefined &&
    content !== children &&
    typeof content === 'string'
      ? spokenOf(children)
      : accessibilityLabel
  return (
    <Text
      maxFontSizeMultiplier={maxScale(type[as].fontSize)}
      {...props}
      {...(label !== undefined && { accessibilityLabel: hidden ? maskSpoken(label) : label })}
      style={[
        type[as],
        { color: color[tone] },
        tabular === true && { fontVariant: ['tabular-nums'] },
        align !== undefined && { textAlign: align },
        style,
      ]}
    >
      {content}
    </Text>
  )
}

function spokenOf(children: ReactNode): string | undefined {
  const text = Array.isArray(children) ? (children as (string | number)[]).join('') : children
  return typeof text === 'string' && text.includes('R$') ? text : undefined
}
