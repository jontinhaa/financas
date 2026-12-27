/** Os direitos da LGPD sem precisar pedir: levar tudo embora ou apagar tudo. */
import { AUTH_ERROR_MESSAGES } from '@financas/app-data/auth/domain/errors.ts'
import { deleteAccountSchema, totpCodeSchema } from '@financas/app-data/auth/domain/schemas.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { transactionsCsv } from '@financas/app-data/settings/spreadsheet.ts'
import { PRIVACY_POLICY_VERSION } from '@financas/app-data/legal/policy.ts'
import { toLocalDate } from '@financas/core'
import { openURL } from 'expo-linking'
import { useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { env } from '../../lib/env.ts'
import { saveToPhone, sendFile } from '../../lib/files.ts'
import { chart, color } from '../../theme/tokens.ts'
import { Button, Group, Row, Section, Tile } from '../../ui/blocks.tsx'
import { Field } from '../../ui/Field.tsx'
import { Download, FileText, Send, Trash } from '../../ui/icons.ts'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { Segmented } from '../../ui/Segmented.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { CodeField } from '../auth/CodeField.tsx'
import { FormError } from '../auth/FormError.tsx'
import { useAuthForm } from '../auth/useAuthForm.ts'
import { fullDate } from '../ledger/days.ts'
import { useSessionMode } from '../session/SessionRoot.tsx'
import { useLocalLedger, useSyncStatus } from '../sync/LedgerDoor.tsx'

export function YourDataScreen() {
  return (
    <PushScreen title="Seus dados">
      <Export />
      <Policy />
      <Remove />
    </PushScreen>
  )
}

type Way = 'save' | 'send'
type Format = 'csv' | 'json'

const FORMATS: Record<Format, string> = {
  csv: 'Todos os lançamentos, para abrir no Excel ou no Google Planilhas.',
  json: 'Tudo o que é seu: contas, lançamentos, regras, planos e histórico, no formato JSON, que outros programas leem.',
}

function Export() {
  const { gateway } = useAuth()
  const { isDemo } = useSessionMode()
  const ledger = useLocalLedger()
  const { pending } = useSyncStatus()
  const toast = useToast()
  const [working, setWorking] = useState<Way | null>(null)
  const [format, setFormat] = useState<Format>('csv')
  const busy = useRef(false)

  const problem = (text: string) => {
    toast({ tone: 'problem', text })
  }
  const work = async (way: Way) => {
    if (pending.some((entry) => entry.refused !== null)) {
      // Este não sobe sozinho: conectar de novo não resolve.
      problem(
        'Tem lançamento que não foi aceito. No Início, toque no aviso, tente de novo ou descarte, e volte aqui.',
      )
      return
    }
    const waiting = await ledger.countWaiting()
    if (waiting > 0) {
      problem('Tem lançamento que ainda não subiu e ficaria de fora. Conecte e tente de novo.')
      return
    }
    const result = await gateway.exportData()
    if (!result.ok) {
      problem(AUTH_ERROR_MESSAGES[result.error])
      return
    }
    // Data de Belém, não UTC: depois das 21h o UTC já é amanhã.
    const today = toLocalDate(new Date())
    const sheet = format === 'csv'
    const text = sheet ? transactionsCsv(result.value) : JSON.stringify(result.value, null, 2)
    if (text === null) {
      problem('Não consegui montar a planilha. O arquivo completo ainda funciona.')
      return
    }
    const name = sheet ? `fin4n-lancamentos-${today}.csv` : `fin4n-meus-dados-${today}.json`
    const type = sheet ? 'text/csv' : 'application/json'
    if (way === 'send') {
      if (!(await sendFile(name, type, text)))
        problem('Não deu para mandar o arquivo. Tente salvar no celular.')
      return
    }
    const outcome = await saveToPhone(name, type, text)
    if (outcome === 'saved') toast({ text: `Pronto: ${name} está na pasta que você escolheu.` })
    if (outcome === 'failed')
      problem('Não deu para salvar. Tente outra pasta ou mande para outro app.')
  }
  const start = (way: Way) => () => {
    if (isDemo) {
      problem('Na demonstração os dados são inventados, então não há o que exportar.')
      return
    }
    if (busy.current) return
    busy.current = true
    setWorking(way)
    void work(way).finally(() => {
      busy.current = false
      setWorking(null)
    })
  }

  return (
    <Section
      first
      title="Levar uma cópia"
      footer={`${FORMATS[format]} O arquivo não tem senha, então escolha bem onde guardar.`}
    >
      <View style={styles.format}>
        <Segmented
          label="O que levar"
          options={[
            { value: 'csv', label: 'Planilha' },
            { value: 'json', label: 'Tudo' },
          ]}
          value={format}
          onChange={setFormat}
        />
      </View>
      <Group>
        <Row
          leading={<Tile icon={Download} tint={chart[0]} />}
          title="Salvar no celular"
          detail={working === 'save' ? 'Preparando…' : 'Você escolhe a pasta'}
          onPress={start('save')}
        />
        <Row
          leading={<Tile icon={Send} tint={chart[2]} />}
          title="Mandar para outro app"
          detail={working === 'send' ? 'Preparando…' : 'Drive, e-mail, computador'}
          onPress={start('send')}
        />
      </Group>
    </Section>
  )
}

function Policy() {
  const web = env.webUrl
  return (
    <Section>
      <Group>
        <Row
          leading={<Tile icon={FileText} tint={chart[5]} />}
          title="Política de privacidade"
          detail={`Versão de ${fullDate(PRIVACY_POLICY_VERSION)}`}
          {...(web !== null && {
            chevron: true,
            onPress: () => void openURL(`${web}/privacidade`),
          })}
        />
      </Group>
    </Section>
  )
}

function Remove() {
  const sheet = useSheet()
  const { isDemo } = useSessionMode()
  const toast = useToast()
  return (
    <Section>
      <Group>
        <Row
          leading={<Tile icon={Trash} tint={color.expense} />}
          title="Excluir a conta"
          detail="Apaga tudo na hora, sem volta"
          chevron
          onPress={() => {
            if (isDemo)
              toast({ tone: 'problem', text: 'Na demonstração não há conta para excluir.' })
            else sheet.open({ title: 'Excluir a conta', body: <DeleteAccount /> })
          }}
        />
      </Group>
    </Section>
  )
}

/** E-mail digitado e, se o 2FA foi conferido há mais de 10 minutos, o código de novo. */
function DeleteAccount() {
  const { gateway, signOut } = useAuth()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [needsCode, setNeedsCode] = useState(false)
  /** O servidor pede o código antes de olhar o e-mail: errado, volta para o campo dele. */
  const [wrongEmail, setWrongEmail] = useState(false)

  const remove = async (typed: string) => {
    const result = await gateway.deleteAccount(typed)
    if (!result.ok && result.error === 'reauth_required') setNeedsCode(true)
    if (result.ok) await signOut('local', 'account_deleted')
    return result
  }
  const byEmail = useAuthForm(deleteAccountSchema, (values) => remove(values.email))
  const byCode = useAuthForm(totpCodeSchema, async (values) => {
    const verified = await gateway.verifyTotp(values.code)
    setCode('')
    if (!verified.ok) return verified
    const result = await remove(email.trim())
    if (!result.ok && result.error === 'email_mismatch') {
      setWrongEmail(true)
      setNeedsCode(false)
    }
    return result
  })

  if (needsCode) {
    return (
      <View style={styles.form}>
        <FormError text={byCode.formError} />
        <Txt>Por segurança, confirme o código do app autenticador para excluir a conta.</Txt>
        {/* Sem conferir sozinho: aqui o último toque é da pessoa. */}
        <CodeField
          value={code}
          onChange={setCode}
          error={byCode.errors.code}
          disabled={byCode.pending}
          autoFocus
        />
        <Button
          kind="danger"
          title={byCode.pending ? 'Excluindo…' : 'Confirmar e excluir'}
          disabled={byCode.pending}
          onPress={() => void byCode.submit({ code })}
        />
      </View>
    )
  }
  return (
    <View style={styles.form}>
      <FormError text={byEmail.formError} />
      <Txt>
        Apaga a conta e todos os dados na hora, sem volta: lançamentos, contas, planos, regras e o
        que ainda não subiu deste celular.
      </Txt>
      <Txt tone="sub">Se quiser guardar alguma coisa, salve uma cópia antes.</Txt>
      <Field
        label="Digite o e-mail da conta para confirmar"
        value={email}
        onChangeText={(text) => {
          setEmail(text)
          setWrongEmail(false)
        }}
        error={
          byEmail.errors.email ?? (wrongEmail ? AUTH_ERROR_MESSAGES.email_mismatch : undefined)
        }
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        inputMode="email"
      />
      <Button
        kind="danger"
        title={byEmail.pending ? 'Excluindo…' : 'Excluir a minha conta'}
        disabled={byEmail.pending}
        onPress={() => void byEmail.submit({ email })}
      />
    </View>
  )
}

const styles = StyleSheet.create({ form: { gap: 16 }, format: { marginBottom: 12 } })
