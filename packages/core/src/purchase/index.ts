export {
  installmentEndings,
  MAX_SIMULATED_INSTALLMENTS,
  MAX_WAIT_MONTHS,
  MIN_SIMULATED_INSTALLMENTS,
  simulatePurchase,
  TIGHT_SLACK_PERCENT,
} from './simulate.ts'
export type {
  InstallmentEnding,
  NoFitReason,
  PaymentSource,
  PurchasePlan,
  SimulatedMonth,
  Simulation,
  SimulationCard,
  SimulationEntry,
  SimulationInput,
  SlackParts,
  Verdict,
  WaitSuggestion,
} from './simulate.ts'
export { cashWithDiscount, compareCashOffer } from './cashOffer.ts'
export { purchaseHistory } from './history.ts'
export type { CashOffer } from './cashOffer.ts'
export { isSimulatedInstallments, parseBeforeBuying, WISH_TITLE_MAX_LENGTH } from './phrase.ts'
export type {
  AccountMatch,
  BeforeBuyingPhrase,
  PurchaseAccount,
  PurchaseQuestion,
  WishPhrase,
} from './phrase.ts'
export {
  defaultRemindOn,
  isWishOpen,
  WISH_REMIND_DAYS,
  WISH_STATUSES,
  wishScoreboard,
} from './wishes.ts'
export type { WishDecision, WishScoreboard, WishScoreItem, WishStatus } from './wishes.ts'
export {
  dayMonth,
  notACardText,
  percentFromBp,
  PLANNER,
  PURCHASE_HINTS,
  renderCashOffer,
  renderSimulation,
  shortMonth,
  WISH_ALREADY_DECIDED,
  whichCardText,
  wishBoughtText,
  wishGaveUpText,
  wishListText,
  wishSavedText,
  wishStillWantText,
  wishUndoneText,
} from './texts.ts'
export type { PlannerTextContext, SimulationLabel, WishLine } from './texts.ts'
export * from './plan/index.ts'
