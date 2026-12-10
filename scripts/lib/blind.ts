// ブラインド解き直し（docs/plan.md 3章の3）の中身。ファイルは触らない純粋関数。
// 1) 問題から正解・解説を抜いた「解答者に渡す形」を作る
// 2) 解答者の答えを、アプリと同じ採点ロジックで正解と照合する
import { NO_ENTRY, scoreQuestion } from '../../src/domain/scoring'
import type { QuestionResponse } from '../../src/domain/scoring'
import { DIRECTION_PAIRS } from '../../src/domain/types'
import type {
  AnswerSheet,
  Direction,
  ExamSet,
  Question,
  QuestionCore,
  QuestionMeta,
  QuestionStatus,
  SetMaterial,
  SetPart,
} from '../../src/domain/types'

/** 解答者に渡す問題。正解・解説・メモ・論点名（ヒントになる）は入れない */
export interface BlindQuestion {
  id: string
  /** どの版を解いたか。照合のときに、解いたあとで問題が直されていないかを確かめる */
  rev: number
  type: Question['type']
  field: Question['field']
  /** 複数問で共通の資料（あれば） */
  context?: string
  question: string
  /** journal：使ってよい勘定科目 */
  accountChoices?: string[]
  /** choice：選択肢 */
  choices?: string[]
  /** numeric：答える値の一覧 */
  asks?: { label: string; unit?: string; directionOptions?: [Direction, Direction] }[]
}

export function toBlindQuestion(q: Question): BlindQuestion {
  return toBlindCore(q, q.meta.rev)
}

/** 大問セットの中の問いにも使う（版は大問セットの rev） */
export function toBlindCore(q: QuestionCore, rev: number): BlindQuestion {
  const base: BlindQuestion = {
    id: q.id,
    rev,
    type: q.type,
    field: q.field,
    ...(q.context !== undefined ? { context: q.context } : {}),
    question: q.question,
  }
  if (q.type === 'journal') return { ...base, accountChoices: [...q.choices].sort() }
  if (q.type === 'choice') return { ...base, choices: [...q.choices].sort() }
  return {
    ...base,
    asks: q.answer.values.map((v) => ({
      label: v.label,
      ...(v.unit !== undefined ? { unit: v.unit } : {}),
      ...(v.direction !== undefined ? { directionOptions: DIRECTION_PAIRS[v.direction] } : {}),
    })),
  }
}

/** 解答者が書く答え1問分（JSONを読んだままなので中身は信用しない） */
export interface BlindAnswer {
  id: string
  rev?: unknown
  answer?: unknown
  /** 問題文があいまい・条件不足などの指摘（なければ書かない） */
  doubt?: unknown
}

export type BlindOutcome =
  | 'match' // 答えが一致
  | 'mismatch' // 答えが違う
  | 'invalid' // 答えの形が読めない
  | 'stale' // 解いたあとで問題が直されている

export interface BlindComparison {
  id: string
  outcome: BlindOutcome
  /** invalid / stale の理由 */
  reason?: string
  /** 解答者の指摘（空なら undefined） */
  doubt?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 解答者に渡す大問セット。解説・作問用の仕訳・答案の欄の計算元（accounts）は入れない */
export interface BlindSet {
  id: string
  rev: number
  part: SetPart
  title: string
  instructions: string
  materials: SetMaterial[]
  /** 答案の様式。blank は「問いのID#値の番号（0から）」 */
  sheet?: AnswerSheet
  questions: BlindQuestion[]
}

export function toBlindSet(set: ExamSet): BlindSet {
  return {
    id: set.id,
    rev: set.meta.rev,
    part: set.part,
    title: set.title,
    instructions: set.instructions,
    materials: set.materials,
    ...(set.sheet
      ? {
          sheet: {
            title: set.sheet.title,
            rows: set.sheet.rows.map((r) => {
              if (!('blank' in r)) return r
              const { accounts: _accounts, ...rest } = r
              return rest
            }),
          },
        }
      : {}),
    questions: set.questions.map((q) => toBlindCore(q, set.meta.rev)),
  }
}

/** 解答者の答えを、採点ロジックに渡せる形にする。読めなければ理由の文字列を返す */
export function toResponse(q: QuestionCore, answer: unknown): QuestionResponse | string {
  if (!isRecord(answer)) return 'answer がない'

  if (q.type === 'journal') {
    const sides: Record<'debit' | 'credit', { account: string; amount: number | null }[]> = {
      debit: [],
      credit: [],
    }
    for (const side of ['debit', 'credit'] as const) {
      const lines = answer[side]
      if (!Array.isArray(lines)) return `answer.${side} が配列でない`
      for (const line of lines as unknown[]) {
        // 「仕訳なし」は金額を書かない（docs/plan.md 6章58）
        if (isRecord(line) && line.account === NO_ENTRY && line.amount === undefined) {
          sides[side].push({ account: NO_ENTRY, amount: null })
          continue
        }
        if (!isRecord(line) || typeof line.account !== 'string' || typeof line.amount !== 'number') {
          return `answer.${side} に account（文字列）と amount（数値）がそろっていない行がある`
        }
        sides[side].push({ account: line.account, amount: line.amount })
      }
    }
    return { type: 'journal', ...sides }
  }

  if (q.type === 'numeric') {
    if (!Array.isArray(answer.values)) return 'answer.values が配列でない'
    const byLabel = new Map<string, Record<string, unknown>>()
    for (const item of answer.values as unknown[]) {
      if (!isRecord(item) || typeof item.label !== 'string') return 'answer.values に label のない値がある'
      byLabel.set(item.label, item)
    }
    const values = []
    for (const expected of q.answer.values) {
      const item = byLabel.get(expected.label)
      if (!item) return `「${expected.label}」の答えがない`
      if (typeof item.value !== 'number') return `「${expected.label}」の value が数値でない`
      values.push({
        value: item.value,
        direction: typeof item.direction === 'string' ? (item.direction as Direction) : null,
      })
    }
    return { type: 'numeric', values }
  }

  if (typeof answer.choice !== 'string') return 'answer.choice が文字列でない'
  return { type: 'choice', choice: answer.choice }
}

export function compareBlindAnswer(q: Question, blind: BlindAnswer): BlindComparison {
  return compareBlindCore(q, q.meta.rev, blind)
}

/** 大問セットの中の問いの照合（rev は大問セットの rev） */
export function compareBlindCore(q: QuestionCore, rev: number, blind: BlindAnswer): BlindComparison {
  const doubt =
    typeof blind.doubt === 'string' && blind.doubt.trim() !== '' ? blind.doubt.trim() : undefined
  const base = { id: q.id, ...(doubt !== undefined ? { doubt } : {}) }

  if (blind.rev !== rev) {
    return {
      ...base,
      outcome: 'stale',
      reason: `解いたのは rev ${String(blind.rev)}、いまの問題は rev ${rev}。書き出しからやり直す`,
    }
  }
  const response = toResponse(q, blind.answer)
  if (typeof response === 'string') return { ...base, outcome: 'invalid', reason: response }
  return { ...base, outcome: scoreQuestion(q, response).correct ? 'match' : 'mismatch' }
}

/** 照合で一致した問題・大問セットを verified にする（中身は変えないので rev と updatedAt はそのまま） */
export function markVerified<T extends { status: QuestionStatus; meta: QuestionMeta }>(
  q: T,
  verifiedBy: string,
  today: string,
): T {
  return { ...q, status: 'verified', meta: { ...q.meta, verifiedBy, verifiedAt: today } }
}

// ---- 表示用 ----

function yen(amount: number): string {
  return amount.toLocaleString('ja-JP')
}

function describeLines(lines: unknown): string {
  if (!Array.isArray(lines) || lines.length === 0) return '（なし）'
  return lines
    .map((line: unknown) =>
      isRecord(line)
        ? `${String(line.account)} ${typeof line.amount === 'number' ? yen(line.amount) : String(line.amount)}`
        : String(line),
    )
    .join('、')
}

/** 正解または解答者の答えを、人が読める1〜2行にする */
export function describeAnswer(type: Question['type'], answer: unknown): string {
  if (!isRecord(answer)) return '（答えなし）'
  if (type === 'journal') {
    return `借方：${describeLines(answer.debit)}\n貸方：${describeLines(answer.credit)}`
  }
  if (type === 'numeric') {
    if (!Array.isArray(answer.values)) return '（答えなし）'
    return answer.values
      .map((v: unknown) =>
        isRecord(v)
          ? `${String(v.label)}＝${typeof v.value === 'number' ? yen(v.value) : String(v.value)}${
              typeof v.direction === 'string' ? `（${v.direction}）` : ''
            }`
          : String(v),
      )
      .join('、')
  }
  return String(answer.choice)
}
