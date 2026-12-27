/** Importar extrato (OFX ou CSV): o arquivo é lido no aparelho, com as regras do site. */
import {
  buildImportRows,
  suggestionsFor,
} from '@financas/app-data/import/domain/buildImportRows.ts'
import {
  askPurchaseText,
  describeSkipped,
  FIT_TEXT,
  FORMAT_LABELS,
  IMPORT_ERROR_MESSAGES,
  ONLY_INCOME_TEXT,
  plural,
} from '@financas/app-data/import/domain/importText.ts'
import {
  LEDGER_ERROR_MESSAGES,
  type LedgerErrorCode,
} from '@financas/app-data/ledger/domain/errors.ts'
import type { ImportOutcome, ImportRecord } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL, formatNumericDay } from '@financas/app-data/lib/format.ts'
import { sha256Hex } from '@financas/app-data/lib/importPlatform.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { findChangedRepeats, fitImport, prepareImport, type PreparedImport } from '@financas/core'
import { useRouter } from 'expo-router'
import { useCallback, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { nativeImportPlatform } from '../../lib/importPlatform.ts'
import { chart, color, space } from '../../theme/tokens.ts'
import { Button, Card, Group, LinkButton, Row, Section, Tile } from '../../ui/blocks.tsx'
import { Chip } from '../../ui/Chip.tsx'
import { haptic } from '../../ui/haptics.ts'
import { CircleCheck, FileUp } from '../../ui/icons.ts'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { ACCOUNT_LOOKS } from '../accounts/looks.ts'
import { AccountPicker } from '../entry/pickers.tsx'

/** Importação que a função da fatura do Inter divide entre vários avisos (falha KK). */
export const SHARED_INTER_IMPORT = '7a1f0c2e-5b3d-4e8a-9c61-fa7a1e2d0001'

export function ImportScreen() {
  return (
    <PushScreen title="Importar extrato">
      <Body />
    </PushScreen>
  )
}

type Step =
  | { kind: 'pick' }
  | { kind: 'preview'; prepared: PreparedImport; name: string }
  | { kind: 'done'; outcome: ImportOutcome }

function Body() {
  const gateway = useLedgerGateway()
  const router = useRouter()
  const sheet = useSheet()
  const { accounts, categories } = useLedgerData()
  const eligible = accounts.filter((a) => a.archivedAt === null)
  const [picked, setPicked] = useState<string | null>(null)
  const account =
    eligible.find((a) => a.id === picked) ??
    eligible.find((a) => a.kind !== 'credit_card') ??
    eligible[0]
  const [step, setStep] = useState<Step>({ kind: 'pick' })
  /** A resposta sobre a linha que o arquivo não explica; vale para este arquivo e esta conta. */
  const [isPurchase, setIsPurchase] = useState<boolean | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const loadRules = useCallback(() => gateway.listRules(), [gateway])
  const rules = useLoad('regras', loadRules)
  const accountId = account?.id ?? ''
  const loadRows = useCallback(
    () => gateway.listAccountTransactions(accountId === '' ? [] : [accountId]),
    [gateway, accountId],
  )
  const existing = useLoad(`importar:${accountId}`, loadRows)
  const [keepRepeats, setKeepRepeats] = useState(false)

  if (account === undefined) {
    return (
      <View style={styles.gutter}>
        <Card>
          <Txt>Cadastre antes a conta desse extrato, em Contas.</Txt>
        </Card>
      </View>
    )
  }

  /** Uma coisa por vez, e nenhum toque duplo. */
  const alone = async (run: () => Promise<void>) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setProblem(null)
    try {
      await run()
    } catch {
      haptic.reject()
      setProblem('Não consegui ler o arquivo. Escolha de novo.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const choose = () =>
    alone(async () => {
      // Só na hora de usar: a tela abre mesmo num APK sem estas peças.
      const [DocumentPicker, { File }] = await Promise.all([
        import('expo-document-picker'),
        import('expo-file-system'),
      ])
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true })
      const asset = result.assets?.[0]
      if (asset === undefined) return
      const file = new File(asset.uri)
      try {
        const prepared = prepareImport(await file.bytes(), nativeImportPlatform)
        if (prepared.ok) {
          setIsPurchase(null)
          setStep({ kind: 'preview', prepared: prepared.value, name: asset.name })
        } else {
          haptic.reject()
          setProblem(IMPORT_ERROR_MESSAGES[prepared.error])
        }
      } finally {
        // A cópia que o seletor deixou no cache tem o extrato inteiro: sai agora.
        if (file.exists) file.delete()
      }
    })

  // O CSV que não diz o que é segue a conta: num cartão, compra é gasto (falha FF).
  const fit =
    step.kind === 'preview'
      ? fitImport(step.prepared, account.kind === 'credit_card', isPurchase)
      : null
  const ready = fit?.ok === true ? fit.prepared : null
  const ask = fit?.ok === true ? fit.ask : null
  const known = existing.result?.ok === true ? existing.result.value : null
  /** Sem as regras e o que já está na conta, repetido passaria batido (falha E1). */
  const checking = existing.result === null || rules.result === null
  const repeats =
    ready !== null && known !== null
      ? new Set(findChangedRepeats(ready.rows, known))
      : new Set<number>()
  const leaving = keepRepeats ? 0 : repeats.size

  const save = (prepared: PreparedImport) =>
    alone(async () => {
      const list = rules.result?.ok === true ? rules.result.value : []
      // As chaves saem do arquivo inteiro, na ordem dele: tirar uma linha antes mudaria as outras.
      const all = await buildImportRows(
        account.id,
        prepared.rows,
        suggestionsFor(prepared.rows, list, categories),
        sha256Hex,
      )
      const rows = keepRepeats ? all : all.filter((_, i) => !repeats.has(i))
      const saved = await gateway.importTransactions(account.id, prepared.format, rows)
      if (!saved.ok) {
        haptic.reject()
        setProblem(LEDGER_ERROR_MESSAGES[saved.error])
        return
      }
      haptic.done()
      setStep({ kind: 'done', outcome: saved.value })
    })

  const look = ACCOUNT_LOOKS[account.kind]

  return (
    <>
      <View style={[styles.gutter, styles.stack]}>
        <Group>
          <Row
            leading={<Tile icon={look.icon} tint={look.tint} />}
            title={account.name}
            detail="De que conta é o extrato"
            chevron
            onPress={() => {
              sheet.open({
                title: 'Conta do extrato',
                body: (
                  <AccountPicker
                    accounts={eligible}
                    value={account.id}
                    onChange={(id) => {
                      setPicked(id)
                      setIsPurchase(null)
                      sheet.close()
                    }}
                  />
                ),
              })
            }}
          />
        </Group>

        {step.kind === 'pick' && (
          <>
            <Txt tone="sub">
              No app do banco, abra o extrato, toque em exportar e escolha OFX ou CSV. Vale também a
              fatura do cartão. Depois traga o arquivo para cá. O que já estiver no app não entra de
              novo.
            </Txt>
            <Button
              title={busy ? 'Lendo…' : 'Escolher arquivo'}
              disabled={busy}
              onPress={() => void choose()}
            />
          </>
        )}

        {step.kind === 'preview' && (
          <>
            <Preview prepared={ready ?? step.prepared} name={step.name} />
            {fit?.ok === false && <Txt tone="warning">{FIT_TEXT[fit.needs]}</Txt>}
            {fit?.ok === true && fit.onlyIncome && <Txt tone="warning">{ONLY_INCOME_TEXT}</Txt>}
            {ask !== null && (
              <Card style={styles.repeats}>
                <Txt accessibilityLiveRegion="polite">{askPurchaseText(ask)}</Txt>
                <View style={styles.answers}>
                  {(
                    [
                      ['É uma compra', true],
                      ['É pagamento ou estorno', false],
                    ] as const
                  ).map(([title, value]) => (
                    <Chip
                      key={title}
                      title={title}
                      selected={isPurchase === value}
                      onPress={() => {
                        haptic.tick()
                        setIsPurchase(value)
                      }}
                    />
                  ))}
                </View>
              </Card>
            )}
            {existing.result?.ok === false && (
              <>
                <Txt tone="expenseText" accessibilityLiveRegion="polite">
                  Não consegui conferir o que já está nesta conta, então pode haver repetido.
                </Txt>
                <LinkButton title="Conferir de novo" onPress={existing.reload} />
              </>
            )}
            {repeats.size > 0 && (
              <Card style={styles.repeats}>
                <Txt style={styles.flex}>
                  {plural(repeats.size, 'parece repetido', 'parecem repetidos')}: mesmo dia e mesmo
                  valor de um que já está nesta conta, com o texto diferente.
                </Txt>
                <Chip
                  title={keepRepeats ? 'Vão entrar' : 'Ficam de fora'}
                  selected={!keepRepeats}
                  onPress={() => {
                    haptic.tick()
                    setKeepRepeats(!keepRepeats)
                  }}
                />
              </Card>
            )}
            <Button
              title={
                busy
                  ? 'Importando…'
                  : checking
                    ? 'Conferindo repetidos…'
                    : `Importar ${plural(step.prepared.rows.length - leaving, 'lançamento', 'lançamentos')}`
              }
              disabled={
                busy ||
                ready === null ||
                known === null ||
                checking ||
                (ask !== null && isPurchase === null) ||
                ready.rows.length === leaving
              }
              onPress={() => {
                if (ready !== null) void save(ready)
              }}
            />
            <LinkButton
              title="Trocar arquivo"
              onPress={() => {
                setProblem(null)
                setStep({ kind: 'pick' })
              }}
            />
          </>
        )}

        {step.kind === 'done' && (
          <>
            <Card style={styles.done}>
              <CircleCheck size={24} color={color.income} />
              <Txt style={styles.flex}>{doneText(step.outcome)}</Txt>
            </Card>
            {step.outcome.inserted > 0 && (
              <Button
                title="Conferir agora"
                onPress={() => {
                  router.push('/revisar')
                }}
              />
            )}
            <LinkButton
              title="Importar outro arquivo"
              onPress={() => {
                setStep({ kind: 'pick' })
              }}
            />
          </>
        )}

        {problem !== null && (
          <Txt tone="expenseText" accessibilityLiveRegion="assertive">
            {problem}
          </Txt>
        )}
      </View>
      <History />
    </>
  )
}

function Preview({ prepared, name }: { prepared: PreparedImport; name: string }) {
  const { period, totals, rows, skipped, format } = prepared
  const left = describeSkipped(skipped)
  return (
    <Card style={styles.preview}>
      <Txt as="headline" numberOfLines={1}>
        {name}
      </Txt>
      <Txt as="footnote" tone="sub">
        {FORMAT_LABELS[format]} · {formatNumericDay(period.first)} a {formatNumericDay(period.last)}
      </Txt>
      <Txt as="title" style={styles.big}>
        {plural(rows.length, 'lançamento', 'lançamentos')}
      </Txt>
      <Txt tone="sub">
        Entraram {formatBRL(totals.incomeCents)} e saíram {formatBRL(totals.expenseCents)}.
      </Txt>
      {left !== null && (
        <Txt as="footnote" tone="sub">
          {left}
        </Txt>
      )}
    </Card>
  )
}

export function doneText({ inserted, existing }: ImportOutcome): string {
  if (inserted === 0) {
    return existing === 1
      ? 'Nada novo: o lançamento desse arquivo já estava no app.'
      : `Nada novo: os ${existing.toLocaleString('pt-BR')} lançamentos desse arquivo já estavam no app.`
  }
  const known = existing > 0 ? ` Outros ${existing.toLocaleString('pt-BR')} já estavam no app.` : ''
  return `${plural(inserted, 'lançamento novo entrou', 'lançamentos novos entraram')}.${known}`
}

function History() {
  const gateway = useLedgerGateway()
  const { accounts } = useLedgerData()
  const sheet = useSheet()
  const load = useCallback(() => gateway.listImports(), [gateway])
  const { result } = useLoad('importacoes', load)
  if (result?.ok !== true || result.value.length === 0) return null
  return (
    <Section title="Importações recentes">
      <Group>
        {result.value.map((record) => {
          const account = accounts.find((a) => a.id === record.accountId)?.name ?? 'Conta'
          return (
            <Row
              key={record.id}
              leading={<Tile icon={FileUp} tint={chart[2]} />}
              title={account}
              detail={`${formatNumericDay(record.firstDate)} a ${formatNumericDay(record.lastDate)} · ${plural(record.rowsInserted, 'lançamento', 'lançamentos')}`}
              chevron
              onPress={() => {
                sheet.open({
                  title: 'Importação',
                  body: <Undo record={record} account={account} />,
                })
              }}
            />
          )
        })}
      </Group>
    </Section>
  )
}

function Undo({ record, account }: { record: ImportRecord; account: string }) {
  const gateway = useLedgerGateway()
  const { close } = useSheet()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  if (record.id === SHARED_INTER_IMPORT) {
    return (
      <View style={styles.undo}>
        <Txt>
          Essa junta todas as compras que o Inter avisou neste cartão. Desfazer apagaria todas de
          uma vez, então o app não deixa. Se uma delas estiver errada, exclua só ela em Lançamentos.
        </Txt>
        <Button title="Entendi" kind="quiet" onPress={close} />
      </View>
    )
  }
  const count = plural(record.rowsInserted, 'lançamento', 'lançamentos')
  return (
    <View style={styles.undo}>
      <Txt>
        Desfazer tira do app até {count} de {account}, inclusive os que você já conferiu e os que
        juntou com um lançado à mão. Não tem volta.
      </Txt>
      {error !== null && <Txt tone="expenseText">{LEDGER_ERROR_MESSAGES[error]}</Txt>}
      <Button
        kind="danger"
        title={busy ? 'Desfazendo…' : 'Desfazer importação'}
        disabled={busy}
        onPress={() => {
          setBusy(true)
          void gateway.deleteImport(record.id).then((removed) => {
            setBusy(false)
            if (!removed.ok) {
              haptic.reject()
              setError(removed.error)
              return
            }
            close()
            toast({ text: 'Importação desfeita.' })
          })
        }}
      />
      <LinkButton title="Cancelar" onPress={close} />
    </View>
  )
}

const styles = StyleSheet.create({
  gutter: { paddingHorizontal: space.gutter },
  stack: { gap: 16 },
  preview: { gap: 4 },
  big: { marginTop: 8 },
  answers: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  repeats: { gap: 12, alignItems: 'flex-start' },
  done: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
  undo: { gap: 14 },
})
