/**
 * "Lance ou pergunte" na tela inicial e a IA opcional (ADR 0019): o core
 * resolve no aparelho; a IA só entra no que ele não entende, se a pessoa ligou.
 */
import { addDays, toLocalDate } from '@financas/core'
import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { PRIVACY_POLICY_VERSION } from '@financas/app-data/legal/policy.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { renderSignedIn } from '../test/renderApp.tsx'

const LOAD = { timeout: 3000 }

function withAccount() {
  const ledger = new FakeLedgerGateway()
  const inter = ledger.addAccount({ name: 'Inter', openingBalanceCents: 100000 })
  return { ledger, inter }
}

async function askBox() {
  return within(await screen.findByRole('region', { name: 'Lance ou pergunte' }, LOAD))
}

describe('Lance ou pergunte', () => {
  it('frase simples vira prévia e só grava no toque em Lançar, sem IA', async () => {
    const { ledger, inter } = withAccount()
    const { user } = renderSignedIn(PATHS.home, ledger)
    const box = await askBox()

    await user.type(box.getByRole('textbox', { name: /Frase de lançamento/ }), 'almoço 32')
    await user.click(box.getByRole('button', { name: 'Enviar' }))
    expect(await box.findByText('R$ 32,00 · Almoço', {}, LOAD)).toBeInTheDocument()
    expect(box.getByText(/Inter · hoje/)).toBeInTheDocument()
    expect(ledger.transactions).toHaveLength(0)

    await user.click(box.getByRole('button', { name: 'Lançar' }))
    expect(await box.findByText(/Lançado: Almoço/, {}, LOAD)).toBeInTheDocument()
    expect(ledger.transactions).toMatchObject([
      {
        accountId: inter.id,
        amountCents: -3200,
        description: 'Almoço',
        occurredOn: toLocalDate(new Date()),
      },
    ])
    expect(ledger.aiCalls).toHaveLength(0)
  })

  it('Descartar não grava nada', async () => {
    const { ledger } = withAccount()
    const { user } = renderSignedIn(PATHS.home, ledger)
    const box = await askBox()
    await user.type(box.getByRole('textbox', { name: /Frase de lançamento/ }), 'uber 18,50')
    await user.click(box.getByRole('button', { name: 'Enviar' }))
    await user.click(await box.findByRole('button', { name: 'Descartar' }, LOAD))
    expect(box.queryByRole('button', { name: 'Lançar' })).toBeNull()
    expect(ledger.transactions).toHaveLength(0)
  })

  it('pergunta comum é respondida pelo core, sem IA', async () => {
    const { ledger, inter } = withAccount()
    const mercado = ledger.categories.find((c) => c.name === 'Mercado')
    const today = toLocalDate(new Date())
    ledger.addTransaction({
      accountId: inter.id,
      categoryId: mercado?.id ?? null,
      amountCents: -12050,
      occurredOn: today,
      description: 'Feira',
    })
    const { user } = renderSignedIn(PATHS.home, ledger)
    const box = await askBox()
    await user.type(
      box.getByRole('textbox', { name: /Frase de lançamento/ }),
      'quanto gastei com mercado esse mês?',
    )
    await user.click(box.getByRole('button', { name: 'Enviar' }))
    expect(await box.findByText(/foram R\$ 120,50 com Mercado/, {}, LOAD)).toBeInTheDocument()
    expect(ledger.aiCalls).toHaveLength(0)
  })

  it('o que o parser não entende, com a IA desligada, mostra a dica e onde ligar', async () => {
    const { ledger } = withAccount()
    const { user } = renderSignedIn(PATHS.home, ledger)
    const box = await askBox()
    await user.type(
      box.getByRole('textbox', { name: /Frase de lançamento/ }),
      'paguei trinta no almoço',
    )
    await user.click(box.getByRole('button', { name: 'Enviar' }))
    expect(await box.findByText(/Não achei o valor.*Ajustes › IA/, {}, LOAD)).toBeInTheDocument()
    expect(ledger.transactions).toHaveLength(0)
  })

  it('com a IA ligada, a leitura dela passa pelo core e vira prévia marcada', async () => {
    const { ledger, inter } = withAccount()
    ledger.aiConsents.push({ granted: true, policyVersion: PRIVACY_POLICY_VERSION })
    ledger.aiReplies.push({
      ok: true,
      value: {
        task: 'entry',
        result: {
          understood: true,
          kind: 'expense',
          amountText: '30',
          description: 'Almoço',
          accountHint: null,
          dateHint: 'ontem',
        },
      },
    })
    const { user } = renderSignedIn(PATHS.home, ledger)
    const box = await askBox()
    await user.type(
      box.getByRole('textbox', { name: /Frase de lançamento/ }),
      'paguei trinta no almoço ontem',
    )
    await user.click(box.getByRole('button', { name: 'Enviar' }))
    expect(await box.findByText('R$ 30,00 · Almoço', {}, LOAD)).toBeInTheDocument()
    expect(box.getByText('Li com a ajuda da IA. Confira antes de lançar.')).toBeInTheDocument()
    // Para a função vai só a frase digitada.
    expect(ledger.aiCalls).toEqual([{ task: 'entry', text: 'paguei trinta no almoço ontem' }])

    await user.click(box.getByRole('button', { name: 'Lançar' }))
    await box.findByText(/Lançado: Almoço/, {}, LOAD)
    expect(ledger.transactions).toMatchObject([
      { accountId: inter.id, amountCents: -3000, occurredOn: addDays(toLocalDate(new Date()), -1) },
    ])
  })

  it('resposta da IA fora do formato não vira lançamento', async () => {
    const { ledger } = withAccount()
    ledger.aiConsents.push({ granted: true, policyVersion: PRIVACY_POLICY_VERSION })
    ledger.aiReplies.push({ ok: true, value: { task: 'entry', result: { accountId: 'injetado' } } })
    const { user } = renderSignedIn(PATHS.home, ledger)
    const box = await askBox()
    await user.type(
      box.getByRole('textbox', { name: /Frase de lançamento/ }),
      'paguei trinta no almoço',
    )
    await user.click(box.getByRole('button', { name: 'Enviar' }))
    expect(await box.findByText(/Não achei o valor/, {}, LOAD)).toBeInTheDocument()
    expect(box.queryByRole('button', { name: 'Lançar' })).toBeNull()
  })
})

describe('IA nos Ajustes', () => {
  it('começa desligada; ligar e desligar ficam registrados com a versão da política', async () => {
    const ledger = new FakeLedgerGateway()
    const { user } = renderSignedIn(PATHS.settings, ledger)
    const region = await screen.findByRole('region', { name: 'IA' }, LOAD)
    const section = within(region)
    const toggle = await section.findByRole(
      'checkbox',
      { name: 'Usar IA quando o app não entender' },
      LOAD,
    )
    expect(toggle).not.toBeChecked()
    expect(section.getByText(/Nunca vão saldos, totais, extratos/)).toBeInTheDocument()

    await user.click(toggle)
    await waitChecked(region, true)
    await user.click(section.getByRole('checkbox', { name: 'Usar IA quando o app não entender' }))
    await waitChecked(region, false)
    expect(ledger.aiConsents).toEqual([
      { granted: true, policyVersion: PRIVACY_POLICY_VERSION },
      { granted: false, policyVersion: PRIVACY_POLICY_VERSION },
    ])
    expect(ledger.voiceConsents).toEqual([])
  })

  it('o áudio do Telegram tem consentimento próprio, que não liga a IA de texto', async () => {
    const ledger = new FakeLedgerGateway()
    const { user } = renderSignedIn(PATHS.settings, ledger)
    const region = await screen.findByRole('region', { name: 'IA' }, LOAD)
    const section = within(region)
    const toggle = await section.findByRole('checkbox', { name: VOICE_LABEL }, LOAD)
    expect(toggle).not.toBeChecked()
    expect(section.getByText(/O áudio vai inteiro para a Groq/)).toBeInTheDocument()

    await user.click(toggle)
    await waitChecked(region, true, VOICE_LABEL)
    expect(ledger.voiceConsents).toEqual([{ granted: true, policyVersion: PRIVACY_POLICY_VERSION }])
    expect(ledger.aiConsents).toEqual([])
    expect(section.getByRole('checkbox', { name: AI_LABEL })).not.toBeChecked()
  })
})

const AI_LABEL = 'Usar IA quando o app não entender'
const VOICE_LABEL = 'Transcrever meus áudios no Telegram'

async function waitChecked(region: HTMLElement, checked: boolean, name = AI_LABEL) {
  await waitFor(() => {
    const box = within(region).getByRole('checkbox', { name })
    if (checked) expect(box).toBeChecked()
    else expect(box).not.toBeChecked()
  })
}
