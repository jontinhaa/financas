import { createContext, use, useCallback, useEffect, useState } from 'react'

/**
 * Versão dos dados. Quando muda, toda carga aberta relê sem limpar a tela. O
 * site não usa (fica em zero); no app, sobe a cada gravação e sincronização.
 */
export const DataVersionContext = createContext(0)

export type LoadResult<T, E extends string> = { ok: true; value: T } | { ok: false; error: E }

/**
 * Carrega dados de uma porta (gateway) e recarrega sob pedido.
 *
 * `key` identifica o que está sendo carregado (ex.: o mês). Ao trocar a key, o
 * resultado antigo deixa de valer na hora: nada de mostrar dezembro com o
 * título de novembro. Ao recarregar a mesma key, o dado atual fica na tela até
 * o novo chegar. Só a resposta mais recente vale.
 * `load` precisa ser estável (useCallback), senão recarrega a cada render.
 */
export function useLoad<T, E extends string>(key: string, load: () => Promise<LoadResult<T, E>>) {
  const [state, setState] = useState<{ key: string; result: LoadResult<T, E> } | null>(null)
  const [nonce, setNonce] = useState(0)
  const version = use(DataVersionContext)

  useEffect(() => {
    let active = true
    void load().then((result) => {
      if (active) setState({ key, result })
    })
    return () => {
      active = false
    }
  }, [key, load, nonce, version])

  const reload = useCallback(() => {
    setNonce((n) => n + 1)
  }, [])

  return { result: state !== null && state.key === key ? state.result : null, reload }
}
