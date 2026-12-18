/**
 * Porta dos dados de contas, categorias e lançamentos (portas e adaptadores).
 *
 * A interface só conhece esta interface. O adaptador real é
 * supabaseLedgerGateway.ts; os testes de tela usam um falso, em memória.
 * Quem filtra por pessoa é a RLS do banco: nenhum método recebe user_id.
 */
import type {
  AiTask,
  BudgetRow,
  Cents,
  ImportFormat,
  InsightRow,
  LocalDate,
  StoredSeries,
  WishStatus,
  YearMonth,
} from '@financas/core'

import type { LedgerResult } from '../domain/errors.ts'
import type {
  Account,
  AccountInput,
  AlertRecord,
  AmountRow,
  Category,
  CategoryInput,
  CategoryRule,
  Goal,
  GoalAllocation,
  ImportOutcome,
  ImportRecord,
  ImportRowInput,
  InstallmentPurchaseInput,
  MonitorChannel,
  MonitorSetting,
  MonthFocus,
  PixProfile,
  TelegramLinkStatus,
  Reimbursement,
  ReimbursementInput,
  ReimbursementSettlement,
  ReviewConfirmation,
  RuleLesson,
  Tag,
  Transaction,
  TransactionInput,
  TransferInput,
  SeriesDecisionInput,
  Wish,
  WishInput,
} from '../domain/types.ts'

/** IA de texto (ADR 0019) e transcrição de áudio do bot (fatia 13): consentimentos separados. */
export type AiConsentKind = 'ai_processing' | 'voice_transcription'

export interface LedgerGateway {
  /** Ativas e arquivadas, em ordem de nome. */
  listAccounts: () => Promise<LedgerResult<Account[]>>
  createAccount: (input: AccountInput) => Promise<LedgerResult<Account>>
  updateAccount: (id: string, input: AccountInput) => Promise<LedgerResult<void>>
  setAccountArchived: (id: string, archived: boolean) => Promise<LedgerResult<void>>
  /** Só apaga conta sem lançamentos (account_has_transactions). */
  deleteAccount: (id: string) => Promise<LedgerResult<void>>

  /** Ativas e arquivadas. */
  listCategories: () => Promise<LedgerResult<Category[]>>
  createCategory: (input: CategoryInput) => Promise<LedgerResult<Category>>
  /** O tipo (gasto ou receita) não muda depois de criada. */
  updateCategory: (
    id: string,
    input: Pick<CategoryInput, 'name' | 'parentId'>,
  ) => Promise<LedgerResult<void>>
  setCategoryArchived: (id: string, archived: boolean) => Promise<LedgerResult<void>>

  /** Lançamentos do mês (calendário de Belém), do mais recente ao mais antigo. */
  listMonthTransactions: (month: YearMonth) => Promise<LedgerResult<Transaction[]>>
  /** Os mais recentes até a data dada: parcelas futuras ficam no mês delas. */
  listRecentTransactions: (limit: number, until: LocalDate) => Promise<LedgerResult<Transaction[]>>
  getTransaction: (id: string) => Promise<LedgerResult<Transaction>>
  /** Todos os valores, de todas as contas, para o core somar os saldos. */
  listAllAmounts: () => Promise<LedgerResult<AmountRow[]>>
  createTransaction: (input: TransactionInput) => Promise<LedgerResult<Transaction>>
  updateTransaction: (id: string, input: TransactionInput) => Promise<LedgerResult<void>>
  /** Excluir uma perna de transferência exclui a outra junto (trigger do banco). */
  deleteTransaction: (id: string) => Promise<LedgerResult<void>>

  /** Todos os lançamentos das contas pedidas (a fatura do cartão é calculada sobre eles). */
  listAccountTransactions: (accountIds: readonly string[]) => Promise<LedgerResult<Transaction[]>>
  /** Grava as parcelas de uma vez; devolve o id do grupo. */
  createInstallmentPurchase: (input: InstallmentPurchaseInput) => Promise<LedgerResult<string>>
  /** Exclui todas as parcelas do grupo. */
  deleteInstallmentGroup: (groupId: string) => Promise<LedgerResult<void>>
  /** Grava as duas pernas de uma vez; devolve o transfer_id. */
  createTransfer: (input: TransferInput) => Promise<LedgerResult<string>>

  /** Grava as linhas de um extrato de uma vez; hash repetido é ignorado. */
  importTransactions: (
    accountId: string,
    format: ImportFormat,
    rows: readonly ImportRowInput[],
  ) => Promise<LedgerResult<ImportOutcome>>
  /** As importações mais recentes primeiro (no máximo 20). */
  listImports: () => Promise<LedgerResult<ImportRecord[]>>
  /** Apaga a importação e, junto, todos os lançamentos dela. */
  deleteImport: (id: string) => Promise<LedgerResult<void>>

  /** Toda a fila de revisão, do mais recente ao mais antigo. */
  listPendingReview: () => Promise<LedgerResult<Transaction[]>>
  countPendingReview: () => Promise<LedgerResult<number>>
  /**
   * Lançamentos que não vieram de extrato, nas contas e no período pedidos:
   * candidatos a "já lancei isso à mão".
   */
  listManualTransactions: (
    accountIds: readonly string[],
    from: LocalDate,
    to: LocalDate,
  ) => Promise<LedgerResult<Transaction[]>>
  /** Confirma os pendentes e aprende as regras; devolve quantos confirmou. */
  confirmReview: (items: readonly ReviewConfirmation[]) => Promise<LedgerResult<number>>
  /**
   * "É o mesmo": o importado fica com as tags do manual, e o manual sai. A
   * categoria é a escolhida na tela ou, sem ela, a do manual; sem nenhuma, o
   * importado continua na fila. Devolve se o importado foi confirmado.
   */
  mergeDuplicate: (
    importedId: string,
    manualId: string,
    categoryId: string | null,
  ) => Promise<LedgerResult<boolean>>

  /**
   * "É pagamento da fatura": a entrada importada no cartão vira a perna de
   * entrada de uma transferência que sai da conta dada. Devolve o transfer_id.
   */
  markCardPayment: (importedId: string, fromAccountId: string) => Promise<LedgerResult<string>>

  listRules: () => Promise<LedgerResult<CategoryRule[]>>
  learnRules: (lessons: readonly RuleLesson[]) => Promise<LedgerResult<void>>
  updateRule: (id: string, categoryId: string) => Promise<LedgerResult<void>>
  deleteRule: (id: string) => Promise<LedgerResult<void>>

  /** Em ordem de nome. */
  listTags: () => Promise<LedgerResult<Tag[]>>
  createTag: (name: string) => Promise<LedgerResult<Tag>>
  deleteTag: (id: string) => Promise<LedgerResult<void>>
  /** Troca a lista inteira de tags do lançamento (até 10). */
  setTransactionTags: (
    transactionId: string,
    tagIds: readonly string[],
  ) => Promise<LedgerResult<void>>

  /** Lançamentos de `first` (inclusive) até `until` (exclusive): a base do painel do mês. */
  listTransactionsBetween: (
    first: LocalDate,
    until: LocalDate,
  ) => Promise<LedgerResult<Transaction[]>>
  /** Os lançamentos pedidos que ainda existem (a ordem não importa). */
  listTransactionsByIds: (ids: readonly string[]) => Promise<LedgerResult<Transaction[]>>
  /** Data do lançamento mais antigo; null = nenhum ainda. */
  firstTransactionDate: () => Promise<LedgerResult<LocalDate | null>>
  /**
   * O histórico inteiro para os painéis (ADR 0035), do mais antigo ao mais
   * novo, só com as colunas que o InsightRow usa, lido em páginas.
   */
  listInsightRows: () => Promise<LedgerResult<InsightRow[]>>

  /** Todos os tetos já definidos; o core escolhe o que vale em cada mês. */
  listBudgets: () => Promise<LedgerResult<BudgetRow[]>>
  /** Teto da categoria de gasto a partir do mês; zero tira o teto dali em diante. */
  setBudget: (
    categoryId: string,
    month: YearMonth,
    plannedCents: Cents,
  ) => Promise<LedgerResult<void>>

  /** Em aberto e recebidos, do mais novo para o mais antigo. */
  listReimbursements: () => Promise<LedgerResult<Reimbursement[]>>
  createReimbursement: (input: ReimbursementInput) => Promise<LedgerResult<Reimbursement>>
  settleReimbursement: (
    id: string,
    settlement: ReimbursementSettlement,
  ) => Promise<LedgerResult<void>>
  /** Volta para "em aberto" (desfaz o recebido). */
  reopenReimbursement: (id: string) => Promise<LedgerResult<void>>
  deleteReimbursement: (id: string) => Promise<LedgerResult<void>>

  /** Geladeira de desejos (ADR 0026): abertos e decididos, do mais novo ao mais antigo. */
  listWishes: () => Promise<LedgerResult<Wish[]>>
  /** Guarda o desejo; a Preguiça pergunta em 7 dias (o banco marca o dia). */
  createWish: (input: WishInput) => Promise<LedgerResult<Wish>>
  /**
   * Ainda quero, desisti ou comprei. O "Desfazer" do app volta para "ainda
   * quero": a pergunta da Preguiça já passou, e o desejo fica aberto sem lembrete.
   */
  setWishStatus: (id: string, status: WishStatus) => Promise<LedgerResult<void>>
  deleteWish: (id: string) => Promise<LedgerResult<void>>

  /**
   * Contas que voltam (ADR 0027): as decisões gravadas, com a chave em hash.
   * O texto da chave nunca vai ao banco: o gateway calcula o hash com o id da
   * sessão (seriesKeyHash do core).
   */
  listSeriesDecisions: () => Promise<LedgerResult<StoredSeries[]>>
  /** O hash da chave para quem está logado, para casar com as decisões. */
  hashSeriesKey: (seriesKey: string) => Promise<LedgerResult<string>>
  createSeriesDecision: (input: SeriesDecisionInput) => Promise<LedgerResult<void>>
  /** Desfazer e "Tirar da lista": apaga a decisão. */
  deleteSeriesDecision: (id: string) => Promise<LedgerResult<void>>

  /** Avisos dos vigias (ADR 0009), do mais novo para o mais antigo, até `limit`. */
  listAlerts: (limit: number) => Promise<LedgerResult<AlertRecord[]>>
  countUnreadAlerts: () => Promise<LedgerResult<number>>
  /** Marca como lidos os que ainda não estavam; lista vazia não faz nada. */
  markAlertsRead: (ids: readonly string[]) => Promise<LedgerResult<void>>
  /**
   * Dispensa o aviso: some da lista e o conteúdo é apagado na hora. A linha
   * fica como trava, para o vigia não repetir o mesmo aviso (ADR 0017).
   */
  dismissAlert: (id: string) => Promise<LedgerResult<void>>
  /** Os vigias embutidos, para ligar e desligar. Aviso só o servidor cria. */
  listMonitors: () => Promise<LedgerResult<MonitorSetting[]>>
  setMonitorEnabled: (id: string, enabled: boolean) => Promise<LedgerResult<void>>
  /** 'telegram' = o aviso também vai ao chat vinculado; 'app' = só no app. */
  setMonitorChannel: (id: string, channel: MonitorChannel) => Promise<LedgerResult<void>>

  /** Se este login está vinculado a um chat do Telegram (ADR 0018). */
  getTelegramLink: () => Promise<LedgerResult<TelegramLinkStatus>>
  /**
   * Gera o token do link t.me/<bot>?start=<token>: vale 10 minutos e uma vez
   * só, e volta só aqui (o banco guarda o hash). Gerar de novo invalida o anterior.
   */
  createTelegramLinkToken: () => Promise<LedgerResult<string>>
  /** Desvincula o chat (e cancela um link ainda não usado). */
  unlinkTelegram: () => Promise<LedgerResult<void>>
  /** Horário em que os avisos não vão ao Telegram ("HH:MM", Belém). Início = fim desliga. */
  setTelegramQuietHours: (start: string, end: string) => Promise<LedgerResult<void>>

  /**
   * Se a pessoa ligou a IA (ADR 0019) ou a transcrição de áudio (fatia 13): o
   * consentimento mais recente daquele tipo. Sem nenhum, false.
   */
  getAiEnabled: (kind?: AiConsentKind) => Promise<LedgerResult<boolean>>
  /** Liga ou desliga, registrando o consentimento na versão da política. */
  setAiEnabled: (
    enabled: boolean,
    policyVersion: string,
    kind?: AiConsentKind,
  ) => Promise<LedgerResult<void>>
  /**
   * Manda à função assistant o texto que o parser local não entendeu. Volta a
   * leitura da IA ainda sem validar: quem confere é o core, fora da carga inicial.
   */
  interpretWithAi: (task: AiTask, text: string) => Promise<LedgerResult<unknown>>

  /**
   * Chave Pix da própria pessoa, para o "Cobrar" (ADR 0028). Só o app lê:
   * o bot e os vigias não. null = sem chave.
   */
  getPixProfile: () => Promise<LedgerResult<PixProfile | null>>
  /** Grava a chave já normalizada pelo core; null apaga. */
  setPixProfile: (profile: PixProfile | null) => Promise<LedgerResult<void>>

  /** Metas, ativas e arquivadas, da mais antiga para a mais nova. */
  listGoals: () => Promise<LedgerResult<Goal[]>>
  createGoal: (name: string) => Promise<LedgerResult<Goal>>
  /** A sobra anotada no mês (uma por mês); null = nada anotado. */
  getGoalAllocation: (month: YearMonth) => Promise<LedgerResult<GoalAllocation | null>>
  /** Anota a sobra; tocar de novo troca a meta e o valor, sem somar. */
  setMonthGoal: (
    goalId: string,
    month: YearMonth,
    amountCents: Cents,
  ) => Promise<LedgerResult<void>>
  /** O "Desfazer" da sobra. */
  deleteGoalAllocation: (id: string) => Promise<LedgerResult<void>>

  /** Vários tetos de uma vez, numa transação: tudo ou nada. */
  setBudgets: (
    month: YearMonth,
    items: readonly { categoryId: string; plannedCents: Cents }[],
  ) => Promise<LedgerResult<void>>

  /** O foco do mês, se houver. */
  getMonthFocus: (month: YearMonth) => Promise<LedgerResult<MonthFocus | null>>
  /** Combina ou muda o foco do mês (um por mês). */
  setMonthFocus: (
    month: YearMonth,
    categoryId: string,
    maxCount: number,
  ) => Promise<LedgerResult<void>>
  /** O "Desfazer" do foco. */
  deleteMonthFocus: (id: string) => Promise<LedgerResult<void>>
}
