/** O que fica fora do app acompanha o que muda dentro: atalhos, widget e avisos do banco. */
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { useEffect } from 'react'
import { AppState } from 'react-native'

import { phone } from '../../lib/phone.ts'
import { collectNotices, startDemoInbox } from '../notices/inbox.ts'
import { useSessionMode } from '../session/SessionRoot.tsx'

const SHORTCUTS = [
  { path: 'lancar', title: 'Lançar' },
  { path: 'financin', title: 'Perguntar' },
  { path: 'contas-a-pagar', title: 'Contas a pagar' },
]

export function PhoneSync() {
  const { isDemo } = useSessionMode()
  const { session } = useAuth()
  const owner = session?.email ?? null
  useEffect(() => {
    phone?.setShortcuts(SHORTCUTS)
    if (isDemo) {
      startDemoInbox()
      return
    }
    if (owner === null) return
    void collectNotices(owner)
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void collectNotices(owner)
    })
    return () => {
      listener.remove()
    }
  }, [isDemo, owner])
  return null
}
