import { use } from 'react'

import { FinancinContext, type FinancinState } from './financinContext.ts'

export function useFinancin(): FinancinState {
  const state = use(FinancinContext)
  if (state === null) throw new Error('useFinancin fora do FinancinProvider')
  return state
}
