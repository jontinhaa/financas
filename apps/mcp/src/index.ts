/** O que os scripts de bin/ usam (Node roda o TypeScript direto, sem build). */
export { createFinancasClient, openStore, STORAGE_KEY } from './client.ts'
export type { SessionStorage } from './client.ts'
export { login, LOGIN_MESSAGES } from './login.ts'
export type { LoginPrompts, LoginResult } from './login.ts'
export { handleMessage, parseErrorResponse } from './protocol.ts'
export { checkPublishableKey, checkSupabaseUrl, sessionDays, sessionExpired } from './session.ts'
export { StoreError } from './store.ts'
export { TOOLS } from './tools.ts'
