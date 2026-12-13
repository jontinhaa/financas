/**
 * Uma rodada dos vigias de uma pessoa: roda cada vigia ligado e devolve os
 * avisos com a chave de cada um. Quem grava ignora a chave repetida, então
 * rodar de novo não repete aviso (ADR 0017).
 */
import { annualBills } from './annualBill.ts'
import { budgetThresholds } from './budgetThreshold.ts'
import { monitorContext, type MonitorContext } from './context.ts'
import { duplicateCharges } from './duplicateCharge.ts'
import { feesSpotted } from './feeSpotted.ts'
import { monthFocusAlerts } from './monthFocus.ts'
import { monthlyClose } from './monthlyClose.ts'
import { alertPayloadSchema, type AlertPayload } from './payload.ts'
import { recurringChanges } from './recurringChange.ts'
import { trends } from './trends.ts'
import type { AlertDraft, MonitorInput, MonitorRule } from './types.ts'
import { unusualSpends } from './unusualSpend.ts'
import { wishChecks } from './wishCheck.ts'

interface Finding {
  dedupeKey: string
  payload: AlertPayload
}

function findingsOf(input: MonitorInput, context: MonitorContext, rule: MonitorRule): Finding[] {
  switch (rule.monitorKey) {
    case 'duplicate_charge':
      return duplicateCharges(input)
    case 'unusual_spend':
      return unusualSpends(input, context)
    case 'budget_threshold':
      return budgetThresholds(input, context)
    case 'trends':
      return trends(input, context, rule)
    case 'monthly_close':
      return monthlyClose(input, context, rule)
    case 'wish_check':
      return wishChecks(input, rule)
    case 'recurring_change':
      return recurringChanges(input)
    case 'annual_bill':
      return annualBills(input, rule)
    case 'fee_spotted':
      return feesSpotted(input)
    // Regra própria: roda abaixo, pelas customRules.
    case 'month_focus':
      return []
  }
}

export function runMonitors(input: MonitorInput): AlertDraft[] {
  if (input.rules.length === 0 && (input.customRules ?? []).length === 0) return []
  const context = monitorContext(input)
  const drafts: AlertDraft[] = []
  for (const rule of input.rules) {
    for (const finding of findingsOf(input, context, rule)) {
      drafts.push({
        ruleId: rule.id,
        monitorKey: rule.monitorKey,
        dedupeKey: finding.dedupeKey,
        // Confere o próprio resultado: aviso fora do formato não vai para o banco.
        payload: alertPayloadSchema.parse(finding.payload),
      })
    }
  }
  for (const finding of monthFocusAlerts(input, context)) {
    drafts.push({
      ruleId: finding.ruleId,
      monitorKey: 'month_focus',
      dedupeKey: finding.dedupeKey,
      payload: alertPayloadSchema.parse(finding.payload),
    })
  }
  return drafts
}
