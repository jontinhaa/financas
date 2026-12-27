/** O que chega de fora do app: aviso do banco, widget e versão nova. */
import type { ReleaseGateway } from '@financas/app-data/release/release.ts'
import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react-native'
import { router, type Href } from 'expo-router'

import { accountOfNotice } from './features/notices/banks.ts'
import {
  collectNotices,
  dropFromInbox,
  pauseInbox,
  readRaw,
  useInbox,
} from './features/notices/inbox.ts'
import { checkUpdate } from './features/update/updates.ts'
import { phone } from './lib/phone.ts'
import { renderApp } from './test/renderApp.tsx'

jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  getEnrolledLevelAsync: () => Promise.resolve(0),
  authenticateAsync: () => Promise.resolve({ success: true }),
}))
jest.mock('./lib/env.ts', () => ({
  env: { supabase: null, webUrl: null, demo: true, version: '0.2.0', build: 5 },
}))
jest.mock('./lib/deviceStorage.ts')
const mockDownload = { uri: null as string | null }
jest.mock('./features/update/installer.ts', () => ({
  channel: 'teste',
  fetchRelease: () => Promise.resolve(mockDownload.uri ?? { problem: 'failed' }),
}))
const mockValues: (string | null)[] = []
const mockNotices = { raw: [] as { id: string }[], off: false }
jest.mock('./lib/phone.ts', () => ({
  phone: {
    setWidget: (_title: string | null, value: string | null) => {
      mockValues.push(value)
    },
    setShortcuts: jest.fn(),
    noticeState: () => ({ on: false, allowed: false, apps: [] }),
    setNotices: (on: boolean) => {
      mockNotices.off = !on
    },
    installedApps: () => [],
    readNotices: () => JSON.stringify(mockNotices.raw),
    dropNotices: (ids: string[]) => {
      mockNotices.raw = mockNotices.raw.filter((n) => !ids.includes(n.id))
    },
    canInstall: () => true,
    install: jest.fn(),
  },
}))

async function open(href?: Href) {
  await renderApp()
  await fireEvent.press(await screen.findByText('Ver com dados inventados'))
  await screen.findByText(/^Livre por dia|^Sem folga/)
  if (href === undefined) return
  await act(() => {
    router.push(href)
  })
}
const button = (name: string | RegExp) => screen.findByRole('button', { name })

describe('compras avisadas pelo banco', () => {
  it('lê só o que é compra', () => {
    const at = Date.parse('2026-12-24T15:00:00Z')
    const raw = (id: string, text: string) => ({ id, app: 'com.itau', title: 'Banco', text, at })
    expect(
      readRaw([
        raw('1', 'Compra de R$ 10,00 aprovada em LOJA SOL'),
        raw('2', 'Compra de R$ 10,00 em LOJA SOL foi negada'),
      ]),
    ).toEqual([
      {
        id: '1',
        app: 'com.itau',
        kind: 'expense',
        cents: 1000,
        who: 'LOJA SOL',
        credit: false,
        on: '2026-12-24',
      },
    ])
  })

  it('só escolhe a conta quando não há dúvida', () => {
    const account = (id: string, name: string, card = false) => ({
      id,
      name,
      kind: card ? ('credit_card' as const) : ('checking' as const),
      openingBalanceCents: 0,
      archivedAt: null,
      card: card ? { closingDay: 1, dueDay: 8, limitCents: null } : null,
    })
    const accounts = [account('a', 'Itaú'), account('b', 'Inter'), account('c', 'Inter ouro', true)]
    expect(accountOfNotice({ app: 'com.itau', credit: false }, accounts)).toBe('a')
    expect(accountOfNotice({ app: 'br.com.intermedium', credit: true }, accounts)).toBe('c')
    expect(accountOfNotice({ app: 'com.itau', credit: true }, accounts)).toBe('')
    expect(accountOfNotice({ app: 'com.picpay', credit: false }, accounts)).toBe('')
    // Cartão com apelido, e é o único: é nele.
    const nickname = [account('a', 'Itaú'), account('d', 'Roxinho', true)]
    expect(accountOfNotice({ app: 'com.itau', credit: true }, nickname)).toBe('d')
  })

  it('ignorada não volta, a sessão que cai segue lendo, e outra pessoa não vê nada', async () => {
    const notice = (id: string) => ({
      id,
      app: 'com.itau',
      title: 'Banco',
      text: `Compra de R$ 10,00 aprovada em LOJA ${id}`,
      at: Date.now(),
    })
    const { result } = await renderHook(() => useInbox())
    const ids = () => result.current.map((i) => i.id)
    mockNotices.raw = [notice('a'), notice('b')]
    await act(() => collectNotices('ana@exemplo.test'))
    expect(ids()).toEqual(['a', 'b'])
    // Chega outra enquanto a pessoa ignora a primeira.
    mockNotices.raw = [notice('c')]
    await act(async () => {
      const collecting = collectNotices('ana@exemplo.test')
      dropFromInbox('a')
      await collecting
    })
    expect(ids()).toEqual(['b', 'c'])

    // A sessão caiu: some da tela, mas não desliga; entrando de novo, está lá.
    await act(() => {
      pauseInbox()
    })
    expect(ids()).toEqual([])
    expect(mockNotices.off).toBe(false)
    await act(() => collectNotices('ana@exemplo.test'))
    expect(ids()).toEqual(['b', 'c'])

    await act(() => {
      pauseInbox()
    })
    mockNotices.raw = [notice('d')]
    await act(() => collectNotices('bia@exemplo.test'))
    expect(ids()).toEqual([])
    expect(mockNotices).toEqual({ raw: [], off: true })
  })

  it('do Início à compra lançada; a ignorada volta com Desfazer', async () => {
    await open()
    await fireEvent.press(await screen.findByText('3 para conferir'))
    expect(await screen.findByText('Padaria Aurora')).toBeOnTheScreen()
    // A padaria é conhecida: já vem com a categoria e o cartão, e lança dali mesmo.
    expect(await screen.findByLabelText(/^Categoria: Comer fora/)).toBeOnTheScreen()
    expect(await screen.findByLabelText(/^Conta: Cartão Norte/)).toBeOnTheScreen()
    // Pix para pessoa não é compra, e sem saber a categoria não lança sozinho.
    expect(screen.getByText('Pix enviado, hoje')).toBeOnTheScreen()
    expect(screen.queryByRole('button', { name: /^Lançar as/ })).toBeNull()
    await fireEvent.press(await screen.findByRole('button', { name: /^Lançar Padaria Aurora/ }))
    await waitFor(() => {
      expect(screen.queryByText('Padaria Aurora')).toBeNull()
    })
    await fireEvent.press(await button('Desfazer'))
    expect(await screen.findByText('Padaria Aurora')).toBeOnTheScreen()

    // Completou o Pix: agora as duas vão num toque só.
    await fireEvent.press(await screen.findByLabelText(/^Categoria: nenhuma/))
    await fireEvent.press(await screen.findByRole('button', { name: 'Lazer' }))
    await fireEvent.press(await screen.findByLabelText(/^Conta: nenhuma/))
    await fireEvent.press(await screen.findByRole('button', { name: /^Banco Norte/ }))
    await fireEvent.press(await screen.findByRole('button', { name: 'Lançar as 2' }))
    await waitFor(() => {
      expect(screen.queryByText('Ana Exemplo')).toBeNull()
    })
    await fireEvent.press(await button('Desfazer'))
    expect(await screen.findByText('Padaria Aurora')).toBeOnTheScreen()
    await fireEvent.press(await screen.findByRole('button', { name: /^Lançar Padaria Aurora/ }))
    await waitFor(() => {
      expect(screen.queryByText('Padaria Aurora')).toBeNull()
    })
    await fireEvent.press(await button('Ignorar'))
    await waitFor(() => {
      expect(screen.queryByText('Ana Exemplo')).toBeNull()
    })
    await fireEvent.press(await button('Desfazer'))
    expect(await screen.findByText('Ana Exemplo')).toBeOnTheScreen()
  })
})

describe('widget', () => {
  it('o endereço dele abre o lançamento novo, e a demonstração não põe valor', async () => {
    await open('/lancar')
    expect(await screen.findByText('Novo lançamento')).toBeOnTheScreen()
    expect(mockValues.length).toBeGreaterThan(0)
    expect(mockValues.filter((v) => v !== null)).toEqual([])
  })
})

describe('versão nova', () => {
  const release = {
    versionCode: 9,
    version: '0.3.0',
    notes: ['Agora com metas.'],
    sizeBytes: 36 * 1024 * 1024,
    sha256: 'a'.repeat(64),
    required: false,
  }
  const gateway = (found: typeof release | null): ReleaseGateway => ({
    newer: () => Promise.resolve({ release: found }),
    downloadUrl: () => Promise.resolve('https://exemplo.test/9.apk'),
  })

  it('avisa uma vez, mostra o que mudou, tenta de novo e instala', async () => {
    const start = Date.now()
    // Sem resposta não conta como conferido: um minuto depois já pergunta de novo.
    const silent: ReleaseGateway = { ...gateway(null), newer: () => Promise.resolve(null) }
    expect(await checkUpdate(silent, start - 61_000)).toBe(false)
    expect(await checkUpdate(gateway(null), start)).toBe(false)
    // Conferiu agora há pouco: não pergunta de novo ao servidor.
    expect(await checkUpdate(gateway(release), start + 1000)).toBe(false)
    expect(await checkUpdate(gateway(release), start + 7 * 3_600_000)).toBe(true)
    expect(await checkUpdate(gateway(release), start + 14 * 3_600_000)).toBe(false)

    await open()
    await fireEvent.press(await screen.findByText('O Fin4n tem versão nova'))
    expect(await screen.findByText('Agora com metas.')).toBeOnTheScreen()

    await fireEvent.press(await button('Baixar, 36 MB'))
    expect(await screen.findByText(/^Não consegui baixar inteiro/)).toBeOnTheScreen()

    mockDownload.uri = 'content://fin4n/9'
    await fireEvent.press(await button('Baixar, 36 MB'))
    await fireEvent.press(await button('Instalar'))
    expect(phone?.install).toHaveBeenCalledWith('content://fin4n/9')
  })
})
