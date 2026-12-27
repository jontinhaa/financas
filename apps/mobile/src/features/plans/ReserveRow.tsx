/** A reserva de emergência, uma só: quanto os planos protegem e onde ela está. */
import type { GoalProgress } from '@financas/app-data/goals/goals.ts'
import { useBalances, useLedgerData } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import type { PlansData } from '@financas/app-data/plans/session/loadPlans.ts'
import { spanText, sumCents } from '@financas/core'
import { View } from 'react-native'

import { color } from '../../theme/tokens.ts'
import { Button, Group, Row, Section, Tile } from '../../ui/blocks.tsx'
import { PiggyBank } from '../../ui/icons.ts'
import { LinesSheet } from '../../ui/LinesSheet.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { GoalForm } from '../goals/GoalsSection.tsx'

export function ReserveRow({
  summary,
  goal,
}: {
  summary: PlansData['summary']
  goal: GoalProgress | null
}) {
  const sheet = useSheet()
  const { accounts } = useLedgerData()
  const balances = useBalances()
  const { reserveCents, reserveMonths, spendingCents, months } = summary
  if (balances.status !== 'ready' || reserveCents === null || spendingCents === null) return null
  const savings = accounts.filter((a) => a.archivedAt === null && a.kind === 'savings')
  const savedCents = sumCents(savings.map((a) => balances.byAccount.get(a.id) ?? 0))
  const where = savings.map((a) => a.name).join(' e ')
  const missing = Math.max(sumCents([reserveCents, -savedCents]), 0)
  const detail =
    savings.length === 0
      ? 'Sem conta de poupança: fica junto do dinheiro do dia a dia'
      : missing === 0
        ? `Protegidos, de ${formatBRL(savedCents)} em ${where}`
        : `${formatBRL(savedCents)} em ${where}, faltam ${formatBRL(missing)}`
  const open = () => {
    sheet.open({
      title: 'Reserva de emergência',
      body: (
        <View style={{ gap: 16 }}>
          <LinesSheet
            lines={[
              ['Gasto num mês típico', spendingCents],
              ...(reserveMonths > 1
                ? [
                    [
                      `Mais ${String(reserveMonths - 1)} ${reserveMonths === 2 ? 'mês' : 'meses'} igual a esse`,
                      sumCents([reserveCents, -spendingCents]),
                    ] as const,
                  ]
                : []),
            ]}
            total={['Reserva que os planos protegem', reserveCents]}
          >
            {savings.length === 0
              ? 'Nenhum plano diz "pode comprar" se a compra mexer nesse valor.'
              : `Em ${where} há ${formatBRL(savedCents)}. ${missing === 0 ? 'O que passa da reserva pode ir para os planos.' : `Faltam ${formatBRL(missing)} para a reserva ficar inteira.`}`}
            {months.length > 0 && ` O mês típico sai de ${spanText(months)}.`}
          </LinesSheet>
          {goal !== null && (
            <Button
              title={`Meta "${goal.goal.name}": ${formatBRL(goal.savedCents)} anotados`}
              kind="quiet"
              onPress={() => {
                sheet.open({ title: goal.goal.name, body: <GoalForm item={goal} /> })
              }}
            />
          )}
        </View>
      ),
    })
  }
  return (
    <Section title="Reserva de emergência">
      <Group>
        <Row
          leading={<Tile icon={PiggyBank} tint={color.income} />}
          title={`${String(reserveMonths)} ${reserveMonths === 1 ? 'mês' : 'meses'} de gasto`}
          detail={detail}
          detailLines={2}
          trailing={
            <Txt as="bodyMedium" tabular>
              {formatBRL(reserveCents)}
            </Txt>
          }
          chevron
          onPress={open}
        />
      </Group>
    </Section>
  )
}
