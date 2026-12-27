/** Cobrar com Pix: a mensagem e o código saem pelo compartilhar do Android. */
import { chargeCode, chargeMessage } from '@financas/app-data/collect/domain/chargeMessage.ts'
import {
  checkPixForm,
  PIX_KEY_OPTIONS,
  type PixFormErrors,
} from '@financas/app-data/collect/domain/pixForm.ts'
import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import type { PixProfile } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import type { OwedItem } from '@financas/app-data/owed/loadOwed.ts'
import { PIX_CITY_MAX, pixKeyTypeOf, type PixKeyType } from '@financas/core'
import { useCallback, useState } from 'react'
import { Share, StyleSheet, View } from 'react-native'

import { Button, LinkButton } from '../../ui/blocks.tsx'
import { Chip } from '../../ui/Chip.tsx'
import { Field } from '../../ui/Field.tsx'
import { haptic } from '../../ui/haptics.ts'
import { useUnsaved } from '../../ui/Sheet.tsx'
import { Txt } from '../../ui/Txt.tsx'

/** Fechou o compartilhar sem escolher: nada a fazer. */
const send = (message: string) => void Share.share({ message }).catch(() => undefined)

export function ChargeForm({ item }: { item: OwedItem }) {
  const gateway = useLedgerGateway()
  const load = useCallback(() => gateway.getPixProfile(), [gateway])
  const { result } = useLoad('chave-pix', load)
  const [saved, setSaved] = useState<PixProfile | null>(null)
  const [editing, setEditing] = useState(false)
  if (result === null) return <Txt tone="sub">Carregando…</Txt>
  if (!result.ok) return <Txt tone="expenseText">{LEDGER_ERROR_MESSAGES[result.error]}</Txt>
  const profile = saved ?? result.value
  const code = profile === null ? null : chargeCode(profile, item.reimbursement.amountCents)
  if (profile === null || code === null || editing) {
    return (
      <PixKeyForm
        initial={profile}
        onSaved={(next) => {
          setSaved(next)
          setEditing(false)
        }}
      />
    )
  }
  return (
    <Preview
      item={item}
      code={code}
      profile={profile}
      onChangeKey={() => {
        setEditing(true)
      }}
    />
  )
}

function Preview({
  item: { reimbursement: r, expense },
  code,
  profile,
  onChangeKey,
}: {
  item: OwedItem
  code: string
  profile: PixProfile
  onChangeKey: () => void
}) {
  const [message, setMessage] = useState(() =>
    chargeMessage({
      debtorName: r.debtorName,
      description: expense?.description ?? null,
      occurredOn: expense?.occurredOn ?? null,
      amountCents: r.amountCents,
    }),
  )
  return (
    <View style={styles.form}>
      <Field
        label="Mensagem"
        value={message}
        multiline
        maxLength={500}
        style={styles.message}
        onChangeText={setMessage}
      />
      <Txt as="footnote" tone="sub">
        O Pix vai com {formatBRL(r.amountCents)} para {profile.key} ({profile.name}). Mudar o texto
        não muda o valor.
      </Txt>
      <Button
        title="Mandar"
        onPress={() => {
          // O código numa linha à parte: copiado junto do texto, o banco recusa.
          send(`${message.trim()}\n\n${code}`)
        }}
      />
      <Button
        kind="quiet"
        title="Mandar só o código"
        onPress={() => {
          send(code)
        }}
      />
      <LinkButton title="Trocar a chave Pix" onPress={onChangeKey} />
    </View>
  )
}

function PixKeyForm({
  initial,
  onSaved,
}: {
  initial: PixProfile | null
  onSaved: (profile: PixProfile) => void
}) {
  const gateway = useLedgerGateway()
  const [type, setType] = useState<PixKeyType>(
    () => (initial === null ? null : pixKeyTypeOf(initial.key)) ?? 'evp',
  )
  const [key, setKey] = useState(initial?.key ?? '')
  const [name, setName] = useState(initial?.name ?? '')
  const [city, setCity] = useState(initial?.city ?? '')
  useUnsaved([type, key, name, city])
  const [errors, setErrors] = useState<PixFormErrors>({})
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const option = PIX_KEY_OPTIONS.find((o) => o.type === type)
  const submit = async () => {
    const checked = checkPixForm({ type, key, name, city })
    if (!checked.ok) {
      haptic.reject()
      setErrors(checked.errors)
      return
    }
    setSaving(true)
    const saved = await gateway.setPixProfile(checked.profile)
    setSaving(false)
    if (!saved.ok) {
      haptic.reject()
      setProblem(LEDGER_ERROR_MESSAGES[saved.error])
      return
    }
    onSaved(checked.profile)
  }
  return (
    <View style={styles.form}>
      <Txt tone="sub">
        Falta sua chave Pix. Ela vai no código que você manda e fica só na sua conta.
      </Txt>
      <View style={styles.wrap}>
        {PIX_KEY_OPTIONS.map((o) => (
          <Chip
            key={o.type}
            title={o.label}
            selected={o.type === type}
            onPress={() => {
              setType(o.type)
              setErrors({})
            }}
          />
        ))}
      </View>
      <Field
        label="Chave"
        value={key}
        placeholder={option?.hint ?? ''}
        autoCapitalize="none"
        autoCorrect={false}
        onChangeText={(text) => {
          setErrors({})
          setKey(text)
        }}
        error={errors.key}
      />
      <Field
        label="Seu nome no Pix"
        value={name}
        autoCorrect={false}
        onChangeText={(text) => {
          setErrors({})
          setName(text)
        }}
        error={errors.name}
      />
      <Field
        label="Cidade"
        value={city}
        maxLength={PIX_CITY_MAX}
        onChangeText={(text) => {
          setErrors({})
          setCity(text)
        }}
        error={errors.city}
      />
      {problem !== null && (
        <Txt as="footnote" tone="expenseText" accessibilityLiveRegion="assertive">
          {problem}
        </Txt>
      )}
      <Button
        title={saving ? 'Salvando…' : 'Guardar a chave'}
        disabled={saving}
        onPress={() => void submit()}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  form: { gap: 14 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  message: { minHeight: 120, paddingVertical: 14, textAlignVertical: 'top' },
})
