import { use } from 'react'

import { AuthContext, type AuthContextValue } from './authContext.ts'

export function useAuth(): AuthContextValue {
  const value = use(AuthContext)
  if (value === null) throw new Error('useAuth precisa estar dentro de <AuthProvider>')
  return value
}
