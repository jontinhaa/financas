/** QA do APK, reteste: aparelho sem trava, parado por mais de meia hora, com fila por enviar. */
import { AuthProvider } from '@financas/app-data/auth/session/AuthProvider.tsx'
import { FakeAuthGateway } from '@financas/app-data/testing/fakeAuthGateway.ts'
import { render, waitFor } from '@testing-library/react-native'
import { useEffect } from 'react'
import { Text } from 'react-native'

it('T1 sair por inatividade guarda o que ainda não subiu, como quando a sessão cai', async () => {
  const auth = new FakeAuthGateway()
  auth.addUser({ email: 'ana@exemplo.test' })
  auth.current = { email: 'ana@exemplo.test', level: 'aal2' }
  const cleared: string[] = []
  const device = {
    forgetPending: () => undefined,
    clearLocalData: (why: string) => {
      cleared.push(why)
      return Promise.resolve()
    },
    useIdle: (enabled: boolean, onIdle: () => void) => {
      useEffect(() => {
        if (enabled) onIdle()
      }, [enabled, onIdle])
    },
  }
  await render(
    <AuthProvider gateway={auth} device={device}>
      <Text>app</Text>
    </AuthProvider>,
  )
  await waitFor(() => {
    expect(cleared.length).toBeGreaterThan(0)
  })
  // 'signed_out' apaga a fila e a chave do disco (SessionRoot).
  expect(cleared).not.toContain('signed_out')
})
