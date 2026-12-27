import { APP_TIME_ZONE } from '@financas/core'

const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: APP_TIME_ZONE,
})

const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: APP_TIME_ZONE })

export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso))
}

export function formatDate(iso: string): string {
  return date.format(new Date(iso))
}

export const SECURITY_EVENT_LABELS: Record<string, string> = {
  recovery_codes_generated: 'Códigos de recuperação gerados',
  recovery_code_used: 'Código de recuperação usado',
  recovery_code_failed: 'Tentativa com código de recuperação errado',
  telegram_code_created: 'Código de vínculo do Telegram gerado',
  telegram_linked: 'Telegram vinculado',
  telegram_unlinked: 'Telegram desvinculado',
  data_exported: 'Dados exportados',
  pix_key_changed: 'Chave Pix trocada',
  pix_key_removed: 'Chave Pix apagada',
  oauth_grant_approved: 'Claude conectado',
  oauth_grant_revoked: 'Acesso do Claude cortado',
}
