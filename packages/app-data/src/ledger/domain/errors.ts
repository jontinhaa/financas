/**
 * Erros esperados de contas, categorias e lançamentos. A camada de dados
 * traduz o erro do banco para um destes; a interface só mostra o texto.
 */
export type LedgerErrorCode =
  | 'duplicate_account'
  | 'duplicate_category'
  | 'account_has_transactions'
  | 'category_depth'
  | 'category_kind'
  | 'duplicate_tag'
  | 'too_many_tags'
  | 'credit_card_import'
  | 'merge_mismatch'
  | 'card_payment_mismatch'
  | 'transfer_unbalanced'
  | 'shared_import'
  | 'reimbursement_over_expense'
  | 'reimbursement_over_income'
  | 'not_found'
  | 'invalid_input'
  | 'insufficient_aal'
  | 'session_expired'
  | 'rate_limited'
  | 'ai_off'
  | 'ai_unavailable'
  /** A parte do banco que isto usa ainda não foi criada (migration por aplicar). */
  | 'not_available'
  | 'network'
  | 'unknown'

/** Textos em pt-BR, curtos e com o próximo passo (tom do AGENTS.md). */
export const LEDGER_ERROR_MESSAGES: Record<LedgerErrorCode, string> = {
  duplicate_account: 'Já existe uma conta ativa com esse nome. Escolha outro.',
  duplicate_category: 'Já existe uma categoria desse tipo com esse nome. Escolha outro.',
  account_has_transactions:
    'Essa conta tem lançamentos, então não dá para excluir. Arquive: ela some das listas e o histórico fica.',
  category_depth: 'Subcategoria fica só um nível abaixo. Escolha uma categoria principal como mãe.',
  category_kind: 'Mãe e subcategoria precisam ser do mesmo tipo (gasto ou receita).',
  duplicate_tag: 'Essa tag já existe. Escolha a que está na lista.',
  too_many_tags: 'Cabem até 10 tags por lançamento. Tire uma antes de pôr outra.',
  credit_card_import:
    'Fatura de cartão entra só em OFX por enquanto. Exporte a fatura nesse formato e tente de novo.',
  merge_mismatch: 'Esses dois lançamentos não batem (conta ou valor diferente). Revise um por um.',
  card_payment_mismatch:
    'Só uma entrada ainda na revisão, numa conta cartão, vira pagamento da fatura. Recarregue a tela.',
  transfer_unbalanced:
    'As duas pontas de uma transferência têm o mesmo valor. Para mudar, exclua e faça de novo.',
  shared_import:
    'Essa junta todas as faturas que o Inter mandou. Desfazer apagaria o cartão inteiro, então não dá. Exclua só a compra errada.',
  reimbursement_over_expense:
    'O que vão te devolver passa do valor do gasto. Diminua um dos reembolsos e tente de novo.',
  reimbursement_over_income:
    'Essa entrada é menor do que o que ela quitaria. Escolha outra entrada ou marque como recebido fora do app.',
  not_found: 'Esse item não existe mais. Recarregue a tela.',
  invalid_input: 'Algum campo não passou na conferência do servidor. Revise e tente de novo.',
  insufficient_aal: 'Sua sessão perdeu a confirmação do 2FA. Saia e entre de novo.',
  session_expired: 'Sua sessão expirou. Saia e entre de novo.',
  rate_limited: 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.',
  ai_off: 'A IA está desligada. Dá para ligar em Ajustes › IA.',
  ai_unavailable: 'A IA não respondeu agora. Tente escrever do jeito simples: almoço 32 inter.',
  not_available:
    'Isso ainda não foi ligado no servidor. Assim que a atualização entrar, passa a gravar.',
  network: 'Sem conexão com o servidor. Confira a internet e tente de novo.',
  unknown: 'Algo deu errado do nosso lado. Tente de novo em instantes.',
}

export type LedgerResult<T> = { ok: true; value: T } | { ok: false; error: LedgerErrorCode }

export const ok = <T>(value: T): LedgerResult<T> => ({ ok: true, value })
export const fail = <T>(error: LedgerErrorCode): LedgerResult<T> => ({ ok: false, error })
