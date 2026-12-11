// 採点ロジック（docs/plan.md 2章C）。画面にも保存にも依存しない純粋関数。
// アプリの採点と、ブラインド解き直しの照合（scripts/blind-compare.ts）の両方で使う。
import { DIRECTION_PAIRS } from './types'
import type {
  ChoiceAnswer,
  Direction,
  JournalAnswer,
  NumericAnswer,
  QuestionCore,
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

/**
 * 「仕訳なし」。勘定科目の1つとして選び、借方に科目だけを入れて（金額は入れない）答える（2026-12-10 本人の判断。docs/plan.md 6章58）。
 * 選択肢に入れるのは、正解が「仕訳なし」の問題と、一部の「仕訳なし」がひっかけの問題だけ。正解が「仕訳なし」のときは、
 * 問題データの正解を借方・貸方とも空にする
 */
export const NO_ENTRY = '仕訳なし'

/** 選択肢に「仕訳なし」がある問題の問題文に、必ず書く使い方（validate が確かめる） */
export const NO_ENTRY_INSTRUCTION = '仕訳が不要なときは、借方の勘定科目で「仕訳なし」を選び、金額は入れないこと。'

/** 正解が「仕訳なし」か（借方・貸方とも空） */
export function isNoEntryAnswer(answer: JournalAnswer): boolean {
  return answer.debit.length === 0 && answer.credit.length === 0
}

function hasAccount(line: JournalLineInput): boolean {
  return line.account !== null && line.account !== ''
}

function hasAmount(line: JournalLineInput): boolean {
  return line.amount !== null && line.amount !== 0
}

/** 「仕訳なし」を、金額を入れずに選んだ行か */
function isNoEntryLine(line: JournalLineInput): boolean {
  return line.account === NO_ENTRY && !hasAmount(line)
}

/** 「仕訳なし」の答え：入れたのが、借方の「仕訳なし」（金額なし）1行だけ */
export function isNoEntryResponse(response: JournalResponse): boolean {
  const debit = response.debit.filter((line) => hasAccount(line) || hasAmount(line))
  const credit = response.credit.filter((line) => hasAccount(line) || hasAmount(line))
  return credit.length === 0 && debit.length === 1 && isNoEntryLine(debit[0] as JournalLineInput)
}

/** 「仕訳なし」を選んでいるか（どの行でも） */
export function usesNoEntry(response: JournalResponse): boolean {
  return [...response.debit, ...response.credit].some((line) => line.account === NO_ENTRY)
}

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

/**
 * 片側で2行以上に入れた科目（採点で無視する行は数えない）。
 * 本試験では「同じ勘定科目を借方・貸方の中で２回使用すると、不正解」になる（借方と貸方に1回ずつは認める）。
 */
export function duplicatedAccounts(lines: readonly JournalLineInput[]): Set<string> {
  const seen = new Set<string>()
  const duplicated = new Set<string>()
  for (const line of lines) {
    if (line.account === null || line.account === '') continue
    if (line.amount === null || line.amount === 0) continue
    if (seen.has(line.account)) duplicated.add(line.account)
    seen.add(line.account)
  }
  return duplicated
}

/** 同じ側に同じ科目を2行以上入れているか */
export function hasDuplicatedAccount(response: JournalResponse): boolean {
  return duplicatedAccounts(response.debit).size + duplicatedAccounts(response.credit).size > 0
}

/** 同じ側の同じ科目を合算して比べた結果（本試験の採点ではない。「1行にまとめれば正解」と知らせるために使う） */
export function matchesWhenMerged(correct: JournalAnswer, response: JournalResponse): boolean {
  return (
    sameTotals(aggregateSide(correct.debit), aggregateSide(response.debit)) &&
    sameTotals(aggregateSide(correct.credit), aggregateSide(response.credit))
  )
}

/** 科目と金額の片方だけを入れた行（書きかけ）か。金額0は入れていない扱い */
export function isIncompleteLine(line: JournalLineInput): boolean {
  // 「仕訳なし」は金額を入れないので、科目だけで書き終わり
  if (isNoEntryLine(line)) return false
  return hasAccount(line) !== hasAmount(line)
}

/** 書きかけの行があるか */
export function hasIncompleteLine(response: JournalResponse): boolean {
  return response.debit.some(isIncompleteLine) || response.credit.some(isIncompleteLine)
}

/** 科目も金額も入れていない行を除く（各側に1行は残す）。採点の前に、足したまま使わなかった行を消すため */
export function withoutBlankLines(response: JournalResponse): JournalResponse {
  const keep = (lines: readonly JournalLineInput[]): JournalLineInput[] => {
    const filled = lines.filter((line) => (line.account !== null && line.account !== '') || line.amount !== null)
    return filled.length > 0 ? filled : [{ account: null, amount: null }]
  }
  return { debit: keep(response.debit), credit: keep(response.credit) }
}

/** 借方・貸方それぞれの金額の合計（金額を入れていない行は0） */
export function journalTotals(response: JournalResponse): { debit: number; credit: number } {
  const sum = (lines: readonly JournalLineInput[]) => lines.reduce((total, line) => total + (line.amount ?? 0), 0)
  return { debit: sum(response.debit), credit: sum(response.credit) }
}

/**
 * 借方と貸方の合計が合っていないとき、その合計を返す（合っていれば null）。
 * どちらかの側に金額をまだ1つも入れていないときは、入れている途中なので null
 */
export function unbalancedTotals(response: JournalResponse): { debit: number; credit: number } | null {
  const totals = journalTotals(response)
  if (totals.debit === 0 || totals.credit === 0) return null
  return totals.debit === totals.credit ? null : totals
}

/**
 * 仕訳：科目と金額の組が完全一致なら正解。行の順番は問わない。
 * 同じ側に同じ科目を2行以上入れたら、合計が合っていても不正解（本試験に合わせる。docs/plan.md 2章C）。
 * 科目と金額の片方だけを入れた行が残っていても不正解（提出前に「入れていない欄があります」と知らせたうえで、そのまま採点したとき）
 */
export function scoreJournal(correct: JournalAnswer, response: JournalResponse): boolean {
  // 正解が「仕訳なし」なら、借方の「仕訳なし」1行だけで正解。正解が仕訳なら、「仕訳なし」を選んだ答えは不正解
  if (isNoEntryAnswer(correct)) return isNoEntryResponse(response)
  if (usesNoEntry(response)) return false
  return !hasDuplicatedAccount(response) && !hasIncompleteLine(response) && matchesWhenMerged(correct, response)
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

/** 入力欄1つの正誤。null は採点の対象にならなかった欄（空欄の行など）で、色を付けない */
export type Mark = 'ok' | 'wrong' | null

/** 仕訳の入力1行の正誤（科目の欄と金額の欄） */
export interface JournalLineMark {
  account: Mark
  amount: Mark
}

export interface JournalSideMark {
  /** 入力した行と同じ順 */
  lines: JournalLineMark[]
  /** 正解にあるのに、どの行にも入力されていない科目の数（足りない行数） */
  missing: number
}

export interface JournalMarks {
  debit: JournalSideMark
  credit: JournalSideMark
}

/**
 * まちがえた行の「正しくはこう」（画面で赤い欄のすぐ下に出すため）。
 * account・amount は直す必要がある欄だけ入る。extra は、正解にない余分な行（消せばよい）
 */
export interface LineCorrection {
  account?: string
  amount?: number
  extra?: true
}

/** 仕訳の片側の直し方：入力した行と同じ順の直し方（直さなくてよい行は null）と、どの行にも入っていない正解の行 */
export interface JournalSideCorrection {
  lines: (LineCorrection | null)[]
  missingLines: { account: string; amount: number }[]
}

export interface JournalCorrections {
  debit: JournalSideCorrection
  credit: JournalSideCorrection
  /** 正解は「仕訳なし」なのに、仕訳を入れた（入れた行はどれも要らない） */
  noEntry?: true
}

function markSide(correctLines: readonly JournalLineInput[], lines: readonly JournalLineInput[]): JournalSideMark {
  return examineSide(correctLines, lines).mark
}

/** 片側の行ごとの正誤と直し方を、同じ割り当てで一度に決める */
function examineSide(
  correctLines: readonly JournalLineInput[],
  lines: readonly JournalLineInput[],
): { mark: JournalSideMark; correction: JournalSideCorrection } {
  const correct = aggregateSide(correctLines)
  const given = aggregateSide(lines)
  // 正解にあるのに入力されていない科目（→その正解の金額）。入力した行に割り当てたら消していく
  const missing = new Map([...correct].filter(([account]) => !given.has(account)))
  const marks: JournalLineMark[] = lines.map(() => ({ account: null, amount: null }))
  const fixes: (LineCorrection | null)[] = lines.map(() => null)
  /** 科目がまちがい（または未選択）で、足りない科目のどれに当たるかを後で決める行 */
  const unmatched: number[] = []

  lines.forEach((line, i) => {
    const account = line.account === null || line.account === '' ? null : line.account
    const amount = line.amount === null || line.amount === 0 ? null : line.amount
    if (account !== null && amount !== null) {
      if (correct.has(account)) {
        // 同じ科目を何行かに分けて入れたときも、金額は合計で比べる（科目の欄は、あとで重なりとしてまちがいにする）
        const ok = given.get(account) === correct.get(account)
        marks[i] = { account: 'ok', amount: ok ? 'ok' : 'wrong' }
        if (!ok) fixes[i] = { amount: correct.get(account) as number }
      } else {
        marks[i] = { account: 'wrong', amount: 'wrong' }
        unmatched.push(i)
      }
    } else if (account === NO_ENTRY) {
      // 正解は仕訳なのに「仕訳なし」を選んだ行：要らない行（正解の行は「足りない」に出る）
      marks[i] = { account: 'wrong', amount: null }
      fixes[i] = { extra: true }
    } else if (account !== null) {
      // 科目だけ入れた行：正解の科目で、ほかの行にも入っていなければ「金額が抜けている」
      if (missing.has(account)) {
        fixes[i] = { amount: missing.get(account) as number }
        missing.delete(account)
        marks[i] = { account: 'ok', amount: 'wrong' }
      }
    } else if (amount !== null) {
      unmatched.push(i)
    }
  })

  // 金額が合っている行は金額を正しい扱いにする（科目だけまちがえた行で、金額まで赤くしない）
  const rest: number[] = []
  for (const i of unmatched) {
    const amount = lines[i]?.amount
    const hit = [...missing].find(([, expected]) => expected === amount)
    if (hit) {
      missing.delete(hit[0])
      marks[i] = { account: 'wrong', amount: 'ok' }
      fixes[i] = { account: hit[0] }
    } else {
      rest.push(i)
    }
  }
  // 同じ科目を2行以上に入れた行は、科目の欄をまちがいにする（本試験では不正解。1行にまとめる）
  const duplicated = duplicatedAccounts(lines)
  lines.forEach((line, i) => {
    const mark = marks[i]
    if (mark && line.account !== null && duplicated.has(line.account) && mark.account === 'ok') {
      marks[i] = { ...mark, account: 'wrong' }
    }
  })
  // 残りの行は、足りない科目が残っていればその行のまちがいとして数える（足りない行数に二重に数えない）
  for (const i of rest) {
    const first = [...missing][0]
    if (first === undefined) {
      // 足りない科目が残っていない＝正解にない余分な行
      if (marks[i]?.account === 'wrong') fixes[i] = { extra: true }
      continue
    }
    missing.delete(first[0])
    marks[i] = { account: 'wrong', amount: 'wrong' }
    fixes[i] = { account: first[0], amount: first[1] }
  }
  // まだ色の付いていない書きかけの行（科目だけ・金額だけ）は、余分な行としてまちがいにする（scoreJournal も不正解にする）
  lines.forEach((line, i) => {
    const mark = marks[i]
    if (isIncompleteLine(line) && mark?.account === null && mark.amount === null) {
      marks[i] = { account: 'wrong', amount: 'wrong' }
      fixes[i] = { extra: true }
    }
  })

  return {
    mark: { lines: marks, missing: missing.size },
    correction: { lines: fixes, missingLines: [...missing].map(([account, amount]) => ({ account, amount })) },
  }
}

/**
 * 仕訳の入力のうち、どの欄がまちがいかを調べる（画面で色を付けるため）。
 * scoreJournal が正解のときは 'wrong' が1つもなく missing も 0、不正解のときは必ずどちらかがある。
 */
export function markJournal(correct: JournalAnswer, response: JournalResponse): JournalMarks {
  if (isNoEntryAnswer(correct) && isNoEntryResponse(response)) {
    const ok = (lines: readonly JournalLineInput[]): JournalSideMark => ({
      lines: lines.map((line) => (isNoEntryLine(line) ? { account: 'ok', amount: null } : { account: null, amount: null })),
      missing: 0,
    })
    return { debit: ok(response.debit), credit: ok(response.credit) }
  }
  return {
    debit: markSide(correct.debit, response.debit),
    credit: markSide(correct.credit, response.credit),
  }
}

/**
 * まちがえた行ごとの「正しくはこう」と、どの行にも入っていない正解の行（markJournal と同じ割り当て）。
 * 赤くした欄のすぐ下に正解を出し、別の表と見比べなくても直し方が分かるようにする
 */
export function journalCorrections(correct: JournalAnswer, response: JournalResponse): JournalCorrections {
  const corrections: JournalCorrections = {
    debit: examineSide(correct.debit, response.debit).correction,
    credit: examineSide(correct.credit, response.credit).correction,
  }
  if (isNoEntryAnswer(correct)) {
    if (isNoEntryResponse(response)) return { debit: { lines: response.debit.map(() => null), missingLines: [] }, credit: { lines: response.credit.map(() => null), missingLines: [] } }
    corrections.noEntry = true
  }
  return corrections
}

/** 数値の入力1つの正誤（数字の欄と、向きのボタン）。向きを問わない値の direction は null */
export interface NumericMark {
  value: Exclude<Mark, null>
  direction: Mark
}

/** 数値の入力のうち、どの欄がまちがいかを調べる。数字と向きの両方が 'ok'（または null）の値が、scoreNumeric の parts で true になる */
export function markNumeric(correct: NumericAnswer, response: NumericResponse): NumericMark[] {
  return correct.values.map((expected, i) => {
    const given = response.values[i]
    return {
      value: given?.value === expected.value ? 'ok' : 'wrong',
      direction: expected.direction === undefined ? null : given?.direction === expected.direction ? 'ok' : 'wrong',
    }
  })
}

/**
 * 借方と貸方を入れかえれば正解になる答えか。初心者に多い「左右が逆」のまちがいを、ことばで知らせるために使う。
 * そのままで正解の答えは false
 */
export function isSwapped(correct: JournalAnswer, response: JournalResponse): boolean {
  if (scoreJournal(correct, response)) return false
  return scoreJournal(correct, { debit: response.credit, credit: response.debit })
}

const SIDE_LABELS = { debit: '借方', credit: '貸方' } as const

/**
 * 入れ忘れらしい欄を、画面に出す短い言葉で返す（採点の前に一度だけ知らせるため）。
 * - 仕訳：科目だけ・金額だけの行
 * - 数値：答えの欄が2つ以上あって一部だけ空の欄と、向き（借方/貸方・益/損）を選んでいない欄
 * 何も入れていない答えは、ここでは扱わない（「解答する」が押せない）
 */
export function missingInputs(question: QuestionCore, response: QuestionResponse): string[] {
  const missing: string[] = []
  if (question.type === 'journal' && response.type === 'journal') {
    for (const side of ['debit', 'credit'] as const) {
      response[side].forEach((line, i) => {
        if (!isIncompleteLine(line)) return
        const where = `${SIDE_LABELS[side]}${i + 1}行目`
        missing.push(hasAccount(line) ? `${where}の金額` : `${where}の科目`)
      })
    }
  } else if (question.type === 'numeric' && response.type === 'numeric') {
    question.answer.values.forEach((ask, i) => {
      const given = response.values[i]
      if (!given || given.value === null) missing.push(ask.label)
      else if (ask.direction !== undefined && (given.direction === undefined || given.direction === null)) {
        missing.push(`${ask.label}の向き（${DIRECTION_PAIRS[ask.direction].join('・')}）`)
      }
    })
  }
  return missing
}

export function scoreChoice(correct: ChoiceAnswer, response: ChoiceResponse): boolean {
  return response.choice !== null && response.choice === correct.choice
}

export function scoreQuestion(question: QuestionCore, response: QuestionResponse): ScoreResult {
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

/** 入力が1つでもあるか（何も入れずに「解答する」を押すのを防ぐ） */
export function hasInput(response: QuestionResponse): boolean {
  if (response.type === 'journal') return usesNoEntry(response) || aggregateSide(response.debit).size + aggregateSide(response.credit).size > 0
  if (response.type === 'numeric') return response.values.some((v) => v.value !== null)
  return response.choice !== null
}

/**
 * 「解答する」を押せない理由（画面にそのまま出す1行。押せるなら null）。
 * 入れていない欄がある・借方と貸方の合計が合わない答えは必ず不正解なので、押しまちがいで採点しない（docs/plan.md 6章42）。
 * 何も入れていない答えはここでは扱わない（hasInput が false のときは、ボタンそのものが押せない）。
 * 理由は、先に直すものから順に1つだけ返す：
 * 1. 「仕訳なし」をほかの行といっしょに入れた（借方に1行だけで答える。6章58）
 * 2. 科目だけ・金額だけの行、空の欄、選んでいない向き
 * 3. 仕訳の借方か貸方に何も入れていない（片側だけの正解はない）
 * 4. 借方と貸方の合計が合わない
 */
export function submitBlockReason(question: QuestionCore, response: QuestionResponse): string | null {
  const noEntry = response.type === 'journal' && usesNoEntry(response)
  if (response.type === 'journal' && noEntry && !isNoEntryResponse(response)) {
    return '「仕訳なし」は、借方の科目に1つだけ入れて、ほかの行は空けて解答します'
  }
  const missing = missingInputs(question, response)
  if (missing.length > 0) return `まだ入れていない欄があります（${missing.join('、')}）`
  if (response.type !== 'journal') return null
  // 「仕訳なし」は借方の科目だけで答えるので、貸方が空でもよい
  const emptySide = noEntry
    ? undefined
    : (['debit', 'credit'] as const).find((side) =>
        response[side].every((line) => (line.account === null || line.account === '') && (line.amount === null || line.amount === 0)),
      )
  if (emptySide !== undefined) return `${SIDE_LABELS[emptySide]}がまだ入っていません`
  return unbalancedTotals(response) !== null ? '借方と貸方の合計が合っていません' : null
}

/**
 * 記録に残す結果を決める。
 * - response が null：何も入れずに「わからない」
 * - gaveUp：途中まで入れてから「わからない」。入れた答えは正解と見比べて見せるが、結果は「わからない」のまま（たまたま合っていても正解にしない）
 * 「わからない」は、復習箱では不正解と同じに扱う（correct は false）
 */
export function attemptOutcome(
  question: QuestionCore,
  response: QuestionResponse | null,
  gaveUp = false,
): { result: 'correct' | 'wrong' | 'unknown'; score: ScoreResult } {
  if (response === null || gaveUp) return { result: 'unknown', score: { correct: false } }
  const score = scoreQuestion(question, response)
  return { result: score.correct ? 'correct' : 'wrong', score }
}
