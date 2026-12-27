/** Há versão nova? Uma resposta para o app inteiro, conferida ao abrir e a cada seis horas. */
import type { AppRelease, ReleaseGateway } from '@financas/app-data/release/release.ts'
import { useSyncExternalStore } from 'react'

import { prefs } from '../../lib/deviceStorage.ts'
import { env } from '../../lib/env.ts'
import { channel, fetchRelease } from './installer.ts'

export interface UpdateState {
  release: AppRelease | null
  /** `full`: falta espaço no aparelho. */
  step: 'idle' | 'downloading' | 'ready' | 'failed' | 'full'
  /** 0 a 1. */
  progress: number
  /** Pronto para instalar. */
  uri: string | null
}

const EVERY_MS = 6 * 60 * 60 * 1000
/** Sem resposta do servidor, a próxima volta ao app já pode perguntar de novo. */
const RETRY_MS = 60 * 1000
const NONE: UpdateState = { release: null, step: 'idle', progress: 0, uri: null }

let state = NONE
let checkedAt = 0
const listeners = new Set<() => void>()

function set(change: Partial<UpdateState>) {
  state = { ...state, ...change }
  for (const listener of listeners) listener()
}

export function useUpdate(): UpdateState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => state,
  )
}

/** Verdadeiro na primeira vez que esta versão nova aparece: é quando a tela abre sozinha. */
export async function checkUpdate(gateway: ReleaseGateway, now = Date.now()): Promise<boolean> {
  if (env.build === 0 || now - checkedAt < EVERY_MS) return false
  checkedAt = now
  const answer = await gateway.newer(channel, env.build)
  // Sem resposta, vale o que já se sabia.
  if (answer === null) {
    checkedAt = now - EVERY_MS + RETRY_MS
    return false
  }
  const { release } = answer
  if (release === null || release.versionCode === state.release?.versionCode) return false
  set({ ...NONE, release })
  const seen = Number(prefs.get('versao-oferecida') ?? '0')
  if (seen >= release.versionCode) return false
  prefs.set('versao-oferecida', String(release.versionCode))
  return true
}

export async function download(gateway: ReleaseGateway): Promise<string | null> {
  const { release } = state
  if (release === null || state.step === 'downloading') return null
  set({ step: 'downloading', progress: 0 })
  let shown = 0
  const got = await fetchRelease(gateway, release, (progress) => {
    // Um por cento de cada vez: a tela não redesenha a cada pedaço que chega.
    if (progress - shown < 0.01) return
    shown = progress
    set({ progress })
  })
  if (typeof got !== 'string') {
    set({ step: got.problem })
    return null
  }
  set({ step: 'ready', uri: got, progress: 1 })
  return got
}

/** Verdadeiro uma vez depois de atualizar. Na primeira instalação não há o que contar. */
export function justUpdated(): boolean {
  const before = prefs.get('versao-aberta')
  prefs.set('versao-aberta', String(env.build))
  return before !== null && Number(before) < env.build
}
