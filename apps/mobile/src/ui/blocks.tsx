/** Blocos de conteúdo: seção, cartão, lista agrupada e linha. Tudo em fundo sólido. */
import type { LucideIcon } from 'lucide-react-native'
import { Children, Fragment, isValidElement, useState, type ReactNode } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'

import { useSpoken } from '../lib/privacy.ts'
import { color, mix, radius, space } from '../theme/tokens.ts'
import { ChevronRight } from './icons.ts'
import { Press } from './Press.tsx'
import { Txt } from './Txt.tsx'
import { useLargeText } from './useLargeText.ts'

export function Section({
  title,
  detail,
  footer,
  first = false,
  onPress,
  children,
}: {
  title?: string
  /** O que vale para todos os cartões de baixo, dito uma vez só. */
  detail?: string
  /** Explicação que não cabe na linha: embaixo do cartão, em letra de apoio. */
  footer?: string
  /** A primeira da tela: o respiro do topo já é o da barra. */
  first?: boolean
  /** Com ação, o título inteiro leva à tela do assunto. */
  onPress?: () => void
  children: ReactNode
}) {
  return (
    <View style={[styles.section, first && styles.first]}>
      {title !== undefined &&
        (onPress === undefined ? (
          <View style={styles.header}>
            <Txt as="title" accessibilityRole="header">
              {title}
            </Txt>
          </View>
        ) : (
          <Press style={styles.header} scaleTo={0.98} onPress={onPress}>
            <Txt as="title">{title}</Txt>
            <ChevronRight size={20} color={color.faint} strokeWidth={2.6} />
          </Press>
        ))}
      {detail !== undefined && (
        <Txt as="subhead" tone="sub" style={styles.detail}>
          {detail}
        </Txt>
      )}
      {children}
      {footer !== undefined && (
        <Txt as="footnote" tone="sub" style={styles.footer}>
          {footer}
        </Txt>
      )}
    </View>
  )
}

export function Card({
  children,
  style,
  onPress,
  label,
}: {
  children: ReactNode
  style?: StyleProp<ViewStyle>
  onPress?: () => void
  label?: string
}) {
  if (onPress === undefined) return <View style={[styles.card, style]}>{children}</View>
  return (
    <Press
      style={[styles.card, style]}
      scaleTo={0.98}
      onPress={onPress}
      {...(label !== undefined && { accessibilityLabel: label })}
    >
      {children}
    </Press>
  )
}

/** Lista agrupada: linhas com um fio entre elas, alinhado ao texto. */
export function Group({
  children,
  inset = 68,
  onGlass = false,
}: {
  children: ReactNode
  inset?: number
  /** Dentro de uma folha: fundo mais claro que o vidro. */
  onGlass?: boolean
}) {
  const rows = Children.toArray(children).filter(Boolean)
  return (
    <View style={[styles.group, onGlass && styles.groupOnGlass]}>
      {rows.map((row, i) => (
        <Fragment key={isValidElement(row) && row.key !== null ? row.key : i}>
          {i > 0 && (
            <View style={[styles.line, onGlass && styles.lineOnGlass, { marginLeft: inset }]} />
          )}
          {row}
        </Fragment>
      ))}
    </View>
  )
}

export function Row({
  leading,
  title,
  detail,
  trailing,
  onPress,
  label,
  chevron = false,
  detailLines = 1,
  titleLines = 1,
}: {
  leading?: ReactNode
  title: string
  detail?: string
  trailing?: ReactNode
  onPress?: () => void
  /** O que o leitor de tela fala no lugar das partes soltas. */
  label?: string
  chevron?: boolean
  detailLines?: number
  titleLines?: number
}) {
  const spoken = useSpoken()
  const large = useLargeText()
  const [pressed, setPressed] = useState(false)
  const inside = (
    <>
      {leading}
      <View style={styles.text}>
        <Txt as="bodyMedium" numberOfLines={large ? 3 : titleLines}>
          {title}
        </Txt>
        {detail !== undefined && (
          <Txt as="footnote" tone="sub" numberOfLines={large ? 3 : detailLines}>
            {detail}
          </Txt>
        )}
        {/* Letra grande: o valor desce, em vez de espremer o nome. */}
        {large && trailing}
      </View>
      {!large && trailing}
      {chevron && <ChevronRight size={18} color={color.faint} strokeWidth={2.4} />}
    </>
  )
  if (onPress === undefined) {
    return (
      <View
        style={styles.row}
        // Uma parada só no leitor de tela: nome, detalhe e valor juntos.
        accessible
        {...(label !== undefined && { accessibilityLabel: spoken(label) })}
      >
        {inside}
      </View>
    )
  }
  return (
    <Press
      scaleTo={1}
      style={[styles.row, pressed && styles.pressed]}
      onPressIn={() => {
        setPressed(true)
      }}
      onPressOut={() => {
        setPressed(false)
      }}
      onPress={onPress}
      {...(label !== undefined && { accessibilityLabel: label })}
    >
      {inside}
    </Press>
  )
}

/** Ícone de categoria: a cor da categoria apagada no fundo e clara no traço. */
export function Tile({
  icon: Icon,
  tint,
  size = 40,
}: {
  icon: LucideIcon
  tint: string
  size?: number
}) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: (size / 40) * radius.tile,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: mix(tint, color.card, 0.2),
      }}
    >
      <Icon size={size / 2} color={mix(tint, '#ffffff', 0.72)} strokeWidth={2} />
    </View>
  )
}

/** Dia num quadro: número grande, mês embaixo. */
export function DateTile({ day, month }: { day: string; month: string }) {
  return (
    <View style={styles.date}>
      <Txt as="statement" tabular>
        {day}
      </Txt>
      <Txt as="tab" tone="sub">
        {month}
      </Txt>
    </View>
  )
}

/** Barra de comparação, sempre com o rótulo e o valor escritos em cima. */
export function CompareBar({
  label,
  value,
  share,
  tint,
  track = false,
  strong = false,
}: {
  label: string
  value: string
  /** 0 a 1, em relação à maior das barras. */
  share: number
  tint: string
  /** Parte de um todo (o limite do cartão): mostra também o que falta. */
  track?: boolean
  /** O rótulo é o nome da coisa, não o apoio: vem em branco, e o valor em cinza. */
  strong?: boolean
}) {
  return (
    <View style={styles.compare} accessible>
      <View style={styles.compareText}>
        <Txt as={strong ? 'headline' : 'footnote'} tone={strong ? 'ink' : 'sub'}>
          {label}
        </Txt>
        <Txt as={strong ? 'subhead' : 'footnote'} tone={strong ? 'sub' : 'ink'} tabular>
          {value}
        </Txt>
      </View>
      <View style={[styles.bar, track && styles.track]}>
        <View
          style={[
            styles.bar,
            { backgroundColor: tint, width: `${Math.max(4, Math.min(100, share * 100))}%` },
          ]}
        />
      </View>
    </View>
  )
}

const BUTTONS = {
  primary: { back: color.ink, ink: 'onInk' },
  quiet: { back: color.fill, ink: 'ink' },
  danger: { back: color.expenseSoft, ink: 'expenseText' },
} as const

export function Button({
  title,
  onPress,
  kind = 'primary',
  disabled = false,
  label,
}: {
  title: string
  /** O que o leitor de tela fala, quando o título sozinho não diz de qual item é. */
  label?: string
  onPress: () => void
  /** `danger`: apaga ou desfaz de vez. */
  kind?: 'primary' | 'quiet' | 'danger'
  disabled?: boolean
}) {
  return (
    <Press
      feedback={kind === 'primary'}
      disabled={disabled}
      accessibilityState={{ disabled }}
      {...(label !== undefined && { accessibilityLabel: label })}
      onPress={onPress}
      // Desligado não tem fundo, só o contorno: com o do secundário, os dois pareciam iguais.
      style={[styles.button, disabled ? styles.buttonOff : { backgroundColor: BUTTONS[kind].back }]}
    >
      <Txt as="headline" align="center" tone={disabled ? 'sub' : BUTTONS[kind].ink}>
        {title}
      </Txt>
    </Press>
  )
}

/** Nada aqui ainda: o que é, e o que fazer para deixar de estar vazio. */
export function Empty({
  icon: Icon,
  title,
  text,
}: {
  icon: LucideIcon
  title: string
  text?: string
}) {
  return (
    <Card style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Icon size={24} color={color.sub} strokeWidth={1.8} />
      </View>
      <Txt as="headline" align="center">
        {title}
      </Txt>
      {text !== undefined && (
        <Txt as="subhead" tone="sub" align="center">
          {text}
        </Txt>
      )}
    </Card>
  )
}

/** Botão só de texto, com área de toque inteira. */
export function LinkButton({
  title,
  onPress,
  danger = false,
  align = 'center',
}: {
  title: string
  onPress: () => void
  /** start = continua o texto de cima. */
  align?: 'center' | 'start'
  /** Apaga ou desfaz de vez. */
  danger?: boolean
}) {
  return (
    <Press style={[styles.link, align === 'start' && styles.linkStart]} onPress={onPress}>
      <Txt
        as="bodyMedium"
        tone={danger ? 'expenseText' : 'link'}
        {...(align === 'center' && { align: 'center' as const })}
      >
        {title}
      </Txt>
    </Press>
  )
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: space.gutter, marginTop: space.section },
  first: { marginTop: 0 },
  footer: { marginTop: 8, paddingHorizontal: 16 },
  header: {
    minHeight: space.touch,
    marginTop: -10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
  },
  card: { backgroundColor: color.card, borderRadius: radius.card, padding: 16 },
  group: { backgroundColor: color.card, borderRadius: radius.card, overflow: 'hidden' },
  groupOnGlass: { backgroundColor: color.onGlass },
  line: { height: StyleSheet.hairlineWidth * 2, backgroundColor: color.line },
  lineOnGlass: { backgroundColor: color.lineOnGlass },
  row: {
    minHeight: space.row,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  pressed: { backgroundColor: color.fill },
  text: { flex: 1, gap: 1 },
  date: { width: 40, alignItems: 'center' },
  compare: { gap: 6, marginTop: 10 },
  compareText: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: 12,
  },
  bar: { height: 12, borderRadius: 6 },
  track: { backgroundColor: color.fill },
  detail: { marginTop: -8, marginBottom: 12 },
  empty: { alignItems: 'center', gap: 4, paddingVertical: 28, paddingHorizontal: 28 },
  emptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    marginBottom: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.fill,
  },
  buttonOff: { borderWidth: 1, borderColor: color.fill },
  button: {
    minHeight: 56,
    borderRadius: 28,
    paddingHorizontal: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkStart: { paddingHorizontal: 0, alignSelf: 'flex-start', alignItems: 'flex-start' },
  link: { minHeight: space.touch, justifyContent: 'center', paddingHorizontal: 12 },
})
