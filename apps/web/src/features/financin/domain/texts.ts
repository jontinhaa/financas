/**
 * Textos do Financin (ADR 0021), num lugar só. Mesma voz do app e dos vigias
 * (ADR 0009): frase curta, coloquial, com o próximo passo, sem bronca e com no
 * máximo um emoji por mensagem.
 */
import type { SmallTalk } from '@financas/core'

export const FINANCIN_NAME = 'Financin'

export const FINANCIN_TAGLINE = 'Responde com os dados do seu app'

export const INTRO =
  'Oi, eu sou o Financin 👋 Pergunte do seu jeito ou lance um gasto. Ex.: quanto gastei com mercado esse mês?'

/** Atalhos que aparecem antes da primeira mensagem: um toque e já pergunta. */
export const SUGGESTIONS = [
  'Onde mais gastei esse mês?',
  'Quanto gastei esse mês?',
  'Como estão os tetos?',
  'Qual o meu saldo?',
] as const

export const PRIVACY_NOTE =
  'As contas são feitas aqui no aparelho. A IA, se ligada em Ajustes, só lê a frase.'

export const LOADING_DATA = 'Ainda estou carregando seus dados. Tenta de novo em um instante.'

export const BUSY = 'Pensando…'

export function smallTalkReply(kind: SmallTalk): string {
  switch (kind) {
    case 'greeting':
      return 'Oi! Me pergunte sobre o seu mês ou lance um gasto, tipo: almoço 32 inter.'
    case 'thanks':
      return 'Tamo junto! Se precisar, é só chamar.'
    case 'help':
      return [
        'Eu respondo com o que está no app:',
        '• quanto gastou (no total ou numa categoria)',
        '• onde mais gastou no mês',
        '• receita, saldo e tetos do orçamento',
        '• comparação com o mês passado',
        'Depois dá para emendar: "e no mês passado?" ou "e com delivery?".',
        'Para lançar, escreva o gasto: almoço 32 inter. Só grava quando você tocar em Lançar.',
      ].join('\n')
  }
}
