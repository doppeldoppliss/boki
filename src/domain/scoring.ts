// 採点ロジック（docs/plan.md 2章C）。画面にも保存にも依存しない純粋関数。
// アプリの採点と、ブラインド解き直しの照合（scripts/blind-compare.ts）の両方で使う。
import type {
  ChoiceAnswer,
  Direction,
  JournalAnswer,
  NumericAnswer,
  Question,
} from './types'

/** 仕訳の入力1行。科目未選択・金額未入力は null */
export interface JournalLineInput {
  account: string | null
  amount: number | null
}

export interface JournalResponse {
  debit: JournalLineInput[]
  credit: JournalLineInput[]
}

/** 数値の入力1つ。正解の values と同じ順に並べる */
export interface NumericInput {
  value: number | null
  direction?: Direction | null
}

export interface NumericResponse {
  values: NumericInput[]
}

export interface ChoiceResponse {
  choice: string | null
}

export type QuestionResponse =
  | ({ type: 'journal' } & JournalResponse)
  | ({ type: 'numeric' } & NumericResponse)
  | ({ type: 'choice' } & ChoiceResponse)

export interface ScoreResult {
  correct: boolean
  /** 数値問題のとき、values それぞれの正誤 */
  parts?: boolean[]
}

/**
 * 仕訳の片側を「科目 → 合計金額」にまとめる。
 * 科目が未選択の行と、金額が未入力（null または 0）の行は無視する。
 */
export function aggregateSide(lines: readonly JournalLineInput[]): Map<string, number> {
  const totals = new Map<string, number>()
  for (const line of lines) {
    if (line.account === null || line.account === '') continue
    if (line.amount === null || line.amount === 0) continue
    totals.set(line.account, (totals.get(line.account) ?? 0) + line.amount)
  }
  return totals
}

function sameTotals(a: Map<string, number>, b: Map<string, number>): boolean {
  if (a.size !== b.size) return false
  for (const [account, amount] of a) {
    if (b.get(account) !== amount) return false
  }
  return true
}

/** 仕訳：同じ側の同じ科目を合算したうえで、科目と金額の組が完全一致なら正解。行の順番は問わない */
export function scoreJournal(correct: JournalAnswer, response: JournalResponse): boolean {
  return (
    sameTotals(aggregateSide(correct.debit), aggregateSide(response.debit)) &&
    sameTotals(aggregateSide(correct.credit), aggregateSide(response.credit))
  )
}

/** 数値：すべての値が整数で一致し、向き（借方/貸方・益/損）を問う値は向きも一致して正解 */
export function scoreNumeric(correct: NumericAnswer, response: NumericResponse): ScoreResult {
  const parts = correct.values.map((expected, i) => {
    const given = response.values[i]
    if (!given || given.value === null) return false
    if (given.value !== expected.value) return false
    if (expected.direction !== undefined && given.direction !== expected.direction) return false
    return true
  })
  return {
    correct: parts.every(Boolean) && response.values.length === correct.values.length,
    parts,
  }
}

export function scoreChoice(correct: ChoiceAnswer, response: ChoiceResponse): boolean {
  return response.choice !== null && response.choice === correct.choice
}

export function scoreQuestion(question: Question, response: QuestionResponse): ScoreResult {
  if (question.type === 'journal' && response.type === 'journal') {
    return { correct: scoreJournal(question.answer, response) }
  }
  if (question.type === 'numeric' && response.type === 'numeric') {
    return scoreNumeric(question.answer, response)
  }
  if (question.type === 'choice' && response.type === 'choice') {
    return { correct: scoreChoice(question.answer, response) }
  }
  throw new Error(
    `問題 ${question.id} は ${question.type} 形式ですが、回答は ${response.type} 形式です`,
  )
}
