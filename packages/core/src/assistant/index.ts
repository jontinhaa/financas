export { classifyText, looksLikeQuestion } from './classifyText.ts'
export type { TextKind } from './classifyText.ts'
export {
  aiQuestionSchema,
  parseFollowUp,
  parseQuestion,
  parseQuestionDetailed,
  QUESTION_INTENTS,
  QUESTION_PERIODS,
  questionFromAi,
  replyToClarify,
} from './question.ts'
export type { QuestionSpan } from './span.ts'
export type { AiQuestion, ParsedQuestion, Question, QuestionIntent } from './question.ts'
export {
  answerQuestion,
  BIGGEST_LIMIT,
  LIST_LIMIT,
  questionRange,
  SUGGESTION_LIMIT,
} from './answer.ts'
export type {
  Answer,
  AnswerCategory,
  AnswerData,
  AnswerOption,
  AnswerTransaction,
} from './answer.ts'
export { categoryPath, MAX_CANDIDATES, resolveSubject, rowsMatchingText } from './subject.ts'
export type { NamedItem, Subject, SubjectFind, SubjectSources } from './subject.ts'
export {
  FOLLOW_UP_LIMIT,
  followUpsFor,
  openingMessage,
  PACE_MIN_DIFF_CENTS,
  PACE_MIN_PERCENT,
  pickOpening,
} from './proactive.ts'
export type { Opening, OpeningInput } from './proactive.ts'
export { smallTalkOf } from './smallTalk.ts'
export type { SmallTalk } from './smallTalk.ts'
export { renderAnswer } from './answerTexts.ts'
export type { AnswerTextContext } from './answerTexts.ts'
export { REDACTED, redactForAi } from './redact.ts'
export {
  AI_TASK_DEFINITIONS,
  AI_TASKS,
  aiEntrySchema,
  aiInterpretationSchema,
  aiLensSchema,
  entryPartsFromAi,
  LENS_PROMPT,
  lensAiTask,
  lensAnswerSchema,
} from './aiTasks.ts'
export type { AiEntry, AiInterpretation, AiTask, AiTaskDefinition } from './aiTasks.ts'
