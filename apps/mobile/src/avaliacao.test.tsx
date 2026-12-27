/** A demonstração como a pessoa vê: o que tem de estar à mão, e o app usando o que já sabe. */
import { noteLedgerChange } from '@financas/app-data/ledger/session/ledgerWrites.ts'
import type { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { toLocalDate } from '@financas/core'
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native'
import { router } from 'expo-router'

import { renderApp } from './test/renderApp.tsx'

jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  getEnrolledLevelAsync: () => Promise.resolve(0),
  authenticateAsync: () => Promise.resolve({ success: true }),
}))
jest.mock('./lib/env.ts', () => ({
  env: { supabase: null, webUrl: null, demo: true, version: '0.1.0' },
}))
jest.mock('./lib/deviceStorage.ts')
const mockDemo: { ledger: FakeLedgerGateway | null } = { ledger: null }
jest.mock('./demo/demoLedger.ts', () => {
  const real = jest.requireActual('./demo/demoLedger.ts') as typeof import('./demo/demoLedger.ts')
  return {
    ...real,
    createDemoLedger: (today: string) => (mockDemo.ledger = real.createDemoLedger(today)),
  }
})

const open = async () => {
  await renderApp()
  await fireEvent.press(await screen.findByText('Ver com dados inventados'))
  await screen.findByText(/deve fechar em/)
}

describe('demonstração', () => {
  it('o topo do Início traz o livre por dia, o que há para usar e a conta vencida, nessa ordem', async () => {
    await open()
    const card = await screen.findByLabelText(/^Livre por dia até .*\. Para usar, nas contas: R\$/)
    expect(card).toBeOnTheScreen()
    const texts = screen
      .getAllByText(/^(Livre por dia.*|Escola de inglês venceu .*|Próximos 30 dias)$/)
      .map((node) => [node.props.children].flat().join('').slice(0, 13))
    expect(texts[0]).toBe('Livre por dia')
    expect(texts[1]).toBe('Escola de ing')
  })

  const go = async (href: '/contas' | '/planos' | '/avisos' | '/te-devem' | '/revisar') => {
    await open()
    await act(() => {
      router.push(href)
    })
  }

  it('Livre por dia: com a fatura logo depois da entrada, os dois valores e a conta de cada um', async () => {
    await open()
    const card = await screen.findByLabelText(/^Livre por dia até /)
    const label = String(card.props.accessibilityLabel)
    if (!label.includes('guardando a fatura')) return
    expect(label).toMatch(/guardando a fatura, R\$.*; deixando a fatura, R\$/)
    await fireEvent.press(card)
    expect(await screen.findByText('Por dia, guardando a fatura')).toBeOnTheScreen()
    expect(screen.getByText('Por dia, deixando a fatura')).toBeOnTheScreen()
  })

  const openCheck = async () => {
    await fireEvent.press(await screen.findByText('Conferir saldo com o banco'))
    await fireEvent.press((await screen.findAllByText('Carteira')).at(-1) as never)
    return screen.findByLabelText('Saldo no banco')
  }
  const check = () => screen.getByRole('button', { name: 'Conferir' })
  const NONE_CHECKED = 'Ainda não conferido'
  const balanceLabel = () => String(screen.getByLabelText(/^Carteira/).props.accessibilityLabel)

  it('conferir saldo: só confere depois de digitar, e zero só vale digitado', async () => {
    await go('/contas')
    const field = await openCheck()
    expect(check()).toBeDisabled()
    await fireEvent.changeText(field, '5')
    expect(check()).not.toBeDisabled()
    await fireEvent.changeText(field, '')
    expect(check()).toBeDisabled()
    await fireEvent.changeText(field, '0')
    expect(check()).not.toBeDisabled()
    await fireEvent.press(check())
    expect(await screen.findByText(/^O banco tem R\$.* a menos$/)).toBeOnTheScreen()
  })

  it('acertar o saldo não vira lançamento; Desfazer devolve o saldo e a marca', async () => {
    await go('/contas')
    await screen.findByText('Conferir saldo com o banco')
    const before = balanceLabel()
    const field = await openCheck()
    await fireEvent.changeText(field, '12345')
    await fireEvent.press(check())
    await fireEvent.press(await screen.findByRole('button', { name: /^Acertar para R\$\s123,45/ }))
    expect(await screen.findByText('Saldo acertado. Agora é o do banco.')).toBeOnTheScreen()
    await waitFor(() => {
      expect(balanceLabel()).toMatch(/R\$\s123,45/)
    })
    expect(screen.queryByText(NONE_CHECKED)).toBeNull()
    await fireEvent.press(await screen.findByText('Desfazer'))
    await waitFor(() => {
      expect(balanceLabel()).toBe(before)
    })
    expect(await screen.findByText(NONE_CHECKED)).toBeOnTheScreen()
  })

  it('chegou lançamento de outro aparelho com a folha aberta: o acerto usa o saldo de agora', async () => {
    await go('/contas')
    const field = await openCheck()
    const asks = () => {
      const { children } = screen.getByText(/^No Fin4n, Carteira tem/).props as {
        children: unknown
      }
      return [children].flat().join('')
    }
    const before = asks()
    const wallet = mockDemo.ledger?.accounts.find((a) => a.name === 'Carteira')
    if (wallet === undefined) throw new Error('sem a Carteira')
    await act(async () => {
      mockDemo.ledger?.addTransaction({
        accountId: wallet.id,
        categoryId: null,
        amountCents: -3000,
        occurredOn: toLocalDate(new Date()),
        description: 'Do Telegram',
      })
      // Passou o prazo da cópia, e o app voltou à frente: ele busca o que há de novo.
      await jest.advanceTimersByTimeAsync(120_000)
      noteLedgerChange()
    })
    await waitFor(() => {
      expect(asks()).not.toBe(before)
    })
    await fireEvent.changeText(field, '10000')
    await fireEvent.press(check())
    await fireEvent.press(await screen.findByRole('button', { name: /^Acertar para R\$\s100,00/ }))
    await screen.findByText('Saldo acertado. Agora é o do banco.')
    await waitFor(() => {
      expect(balanceLabel()).toMatch(/R\$\s100,00/)
    })
  })

  it('reserva e metas: uma reserva só, e o total de cima conta as metas', async () => {
    await go('/planos')
    expect(await screen.findByText(/em planos e R\$.*em metas\.$/)).toBeOnTheScreen()
    await fireEvent.press(await screen.findByText('3 meses de gasto'))
    expect(await screen.findByText('Reserva que os planos protegem')).toBeOnTheScreen()
  })

  it('o fechamento tem um interruptor só', async () => {
    await go('/avisos')
    await screen.findByText('Cobrança repetida')
    expect(screen.getAllByRole('switch', { name: 'Fechamento do mês' })).toHaveLength(1)
  })

  it('o Pix menor que a dívida vira pergunta, e o sim deixa só o que falta', async () => {
    await go('/te-devem')
    expect(await screen.findByText(/Foi Bia pagando uma parte/)).toBeOnTheScreen()
    await fireEvent.press(screen.getByRole('button', { name: /^Sim, faltam R\$\s20,00/ }))
    expect(
      await screen.findByText(/^Bia pagou R\$\s40,00\. Faltam R\$\s20,00\.$/),
    ).toBeOnTheScreen()
  })

  it('Segurança mostra o botão de sair de todos, desligado e com o motivo', async () => {
    await open()
    await act(() => {
      router.push('/seguranca')
    })
    expect(await screen.findByRole('button', { name: 'Sair de todos os aparelhos' })).toBeDisabled()
    expect(screen.getByText(/^Desligado na demonstração/)).toBeOnTheScreen()
  })

  it('a frase com o lugar pela metade já vem com a categoria e o cartão de sempre', async () => {
    await open()
    await fireEvent.press(await screen.findByLabelText('Lance ou pergunte ao Financin'))
    await fireEvent.changeText(
      await screen.findByLabelText('Mensagem para o Financin'),
      'tacaca 25',
    )
    await fireEvent.press(screen.getByLabelText('Enviar'))
    expect(await screen.findByText('Comer fora · Cartão Norte')).toBeOnTheScreen()
  })

  const newEntry = async (...keys: string[]) => {
    await open()
    await fireEvent.press(screen.getByLabelText('Novo lançamento'))
    for (const name of keys) await fireEvent.press(screen.getByRole('button', { name }))
  }
  const describe3x = async () => {
    await fireEvent.press(await screen.findByText('À vista'))
    await fireEvent.press(await screen.findByText(/^3×/))
    await fireEvent.press(await screen.findByLabelText('Voltar de Parcelas'))
  }

  it('3× escolhido não vira à vista quando o nome do lugar muda (falha Y2)', async () => {
    await newEntry('3', '0', '0', '0', '0')
    await fireEvent.changeText(await screen.findByLabelText('Descrição'), 'Tacacá da Esquina')
    await describe3x()
    await fireEvent.changeText(await screen.findByLabelText('Descrição'), 'Ferragem Central')
    expect(screen.getByText('3×')).toBeOnTheScreen()
    expect(screen.getByLabelText(/^Sai de: Cartão Norte/)).toBeOnTheScreen()
    await fireEvent.press(screen.getByRole('button', { name: 'Lançar' }))
    expect(await screen.findByText(/^Ferragem Central.*3×/)).toBeOnTheScreen()
  })

  it('parcelas ditas ao Financin ficam no cartão ao tocar num lugar pago pelo banco (falha Y6)', async () => {
    await open()
    await fireEvent.press(await screen.findByLabelText('Lance ou pergunte ao Financin'))
    await fireEvent.changeText(
      await screen.findByLabelText('Mensagem para o Financin'),
      'ferragem 300 em 3x',
    )
    await fireEvent.press(screen.getByLabelText('Enviar'))
    await fireEvent.press(await screen.findByRole('button', { name: 'Conferir e lançar' }))
    const [usual] = await screen.findAllByText(/^Ferragem Central · /)
    if (usual === undefined) throw new Error('sem sugestão')
    await fireEvent.press(usual)
    expect(await screen.findByDisplayValue('Ferragem Central')).toBeOnTheScreen()
    expect(screen.getByLabelText(/^Sai de: Cartão Norte/)).toBeOnTheScreen()
    await fireEvent.press(screen.getByRole('button', { name: 'Lançar' }))
    expect(await screen.findByText(/^Ferragem Central.*3×/)).toBeOnTheScreen()
  })

  it('conta e categoria escolhidas à mão ficam, mesmo tocando numa sugestão', async () => {
    await newEntry('5', '0', '0')
    await fireEvent.press(await screen.findByLabelText(/^Categoria: /))
    await fireEvent.press(await screen.findByRole('button', { name: 'Lazer' }))
    await fireEvent.press(await screen.findByLabelText(/^Sai de: /))
    await fireEvent.press(await screen.findByRole('button', { name: /^Banco Norte/ }))
    await fireEvent.changeText(await screen.findByLabelText('Descrição'), 'tacaca')
    const [usual] = await screen.findAllByText(/^Tacacá da Esquina · /)
    if (usual === undefined) throw new Error('sem sugestão')
    await fireEvent.press(usual)
    expect(await screen.findByDisplayValue('Tacacá da Esquina')).toBeOnTheScreen()
    expect(screen.getByLabelText(/^Categoria: Lazer/)).toBeOnTheScreen()
    expect(screen.getByLabelText(/^Sai de: Banco Norte/)).toBeOnTheScreen()
  })
})
