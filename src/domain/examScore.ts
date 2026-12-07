// 大問セット・模試の採点（docs/plan.md 6章28）。画面にも保存にも依存しない純粋関数。
// 配点は本試験どおり。仕訳は1問、数値問題は値1つ、択一は1問を「1欄」とし、大問の配点を欄の数で均等に分ける
// （第1問は仕訳5問×4点、第4問(1)は仕訳3問×4点になる）。
import { EXAM_PARTS } from './examPart'
import { missingInputs, scoreQuestion } from './scoring'
import type { QuestionResponse } from './scoring'
import { DIRECTION_PAIRS } from './types'
import type { ExamSet, SetPart, SetQuestion } from './types'

/** 合格ライン */
export const PASS_LINE = 70
/** 余裕をもって合格するための目安（方針書：70点ちょうどでなく75点を目標に） */
export const TARGET_SCORE = 75

export function partPoints(part: SetPart): number {
  return EXAM_PARTS.find((p) => p.id === part)?.points ?? 0
}

export function partName(part: SetPart): string {
  return EXAM_PARTS.find((p) => p.id === part)?.name ?? part
}

/** 1問が答案の何欄か */
export function unitsOf(q: SetQuestion): number {
  return q.type === 'numeric' ? q.answer.values.length : 1
}

export function totalUnits(set: Pick<ExamSet, 'questions'>): number {
  return set.questions.reduce((sum, q) => sum + unitsOf(q), 0)
}

/** 1欄の点。配点が欄の数で割り切れないときは null（validate がエラーにする） */
export function pointsPerUnit(set: Pick<ExamSet, 'part' | 'questions'>): number | null {
  const units = totalUnits(set)
  const points = partPoints(set.part)
  if (units === 0 || points % units !== 0) return null
  return points / units
}

/** 欄1つの採点結果 */
export interface UnitResult {
  questionId: string
  /** 数値問題の何番目の値か（仕訳・択一は0） */
  index: number
  answered: boolean
  correct: boolean
  points: number
}

export interface SetScore {
  setId: string
  part: SetPart
  points: number
  maxPoints: number
  units: UnitResult[]
  /** 入力した欄の数 */
  answered: number
}

/** 何か入力したか（仕訳は科目か金額を1つでも入れた、数値はその値を入れた、択一は選んだ） */
function answeredParts(q: SetQuestion, response: QuestionResponse | undefined): boolean[] {
  const n = unitsOf(q)
  if (!response || response.type !== q.type) return Array.from({ length: n }, () => false)
  if (response.type === 'journal') {
    const any = [...response.debit, ...response.credit].some(
      (l) => (l.account !== null && l.account !== '') || (l.amount !== null && l.amount !== 0),
    )
    return [any]
  }
  if (response.type === 'numeric') {
    return Array.from({ length: n }, (_, i) => {
      const v = response.values[i]
      return v !== undefined && v.value !== null
    })
  }
  return [response.choice !== null]
}

/** 大問セット1つを採点する。responses は中の問いのID → 答え */
export function scoreSet(set: ExamSet, responses: Readonly<Record<string, QuestionResponse>>): SetScore {
  const per = pointsPerUnit(set) ?? 0
  const units: UnitResult[] = []
  for (const q of set.questions) {
    const response = responses[q.id]
    const answered = answeredParts(q, response)
    let corrects: boolean[]
    if (!response || response.type !== q.type) {
      corrects = answered.map(() => false)
    } else {
      const result = scoreQuestion(q, response)
      corrects = q.type === 'numeric' ? (result.parts ?? []).map(Boolean) : [result.correct]
    }
    answered.forEach((a, index) => {
      const correct = a && (corrects[index] ?? false)
      units.push({ questionId: q.id, index, answered: a, correct, points: correct ? per : 0 })
    })
  }
  return {
    setId: set.id,
    part: set.part,
    points: units.reduce((s, u) => s + u.points, 0),
    maxPoints: partPoints(set.part),
    units,
    answered: units.filter((u) => u.answered).length,
  }
}

export type Verdict = 'safe' | 'narrow' | 'short'

/** 合計点の判定：75点以上は合格圏、70〜74点は合格圏（余裕は小さい）、70点未満は届かない */
export function verdictOf(points: number): Verdict {
  if (points >= TARGET_SCORE) return 'safe'
  if (points >= PASS_LINE) return 'narrow'
  return 'short'
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  safe: '合格圏',
  narrow: '合格圏（余裕は小さい）',
  short: '合格ラインに届かない',
}

export interface MockScore {
  parts: SetScore[]
  points: number
  maxPoints: number
  verdict: Verdict
}

/** 模試1回分の採点。sets は模試の順の大問セット */
export function scoreMock(
  sets: readonly ExamSet[],
  responses: Readonly<Record<string, QuestionResponse>>,
): MockScore {
  const parts = sets.map((s) => scoreSet(s, responses))
  const points = parts.reduce((sum, p) => sum + p.points, 0)
  return {
    parts,
    points,
    maxPoints: parts.reduce((sum, p) => sum + p.maxPoints, 0),
    verdict: verdictOf(points),
  }
}

/** 提出前に知らせる「入れ忘れらしい所」1つ。questionId と index で答案の欄を指す */
export interface InputIssue {
  questionId: string
  index: number
  text: string
}

/** 問いの文の1行目を短くしたもの（「問1」「(2)」などの番号が先頭に来る） */
function shortTitle(q: SetQuestion): string {
  const first = (q.question.split('\n')[0] ?? '').trim()
  return first.length > 14 ? `${first.slice(0, 14)}…` : first
}

/**
 * 提出前に知らせる、入れ忘れらしい所（未入力の欄とは別に数える）。
 * - 数値：数字を入れたのに、向き（借方/貸方・益/損）を選んでいない欄
 * - 仕訳：科目だけ・金額だけの行
 * 本試験には同じ知らせはないが、入れ忘れで点を落とす練習にはならないので知らせる
 */
export function inputIssues(set: ExamSet, responses: Readonly<Record<string, QuestionResponse>>): InputIssue[] {
  const issues: InputIssue[] = []
  for (const q of set.questions) {
    const response = responses[q.id]
    if (!response || response.type !== q.type) continue
    if (q.type === 'numeric' && response.type === 'numeric') {
      q.answer.values.forEach((ask, index) => {
        const given = response.values[index]
        if (ask.direction === undefined || !given || given.value === null) return
        if (given.direction === undefined || given.direction === null) {
          issues.push({ questionId: q.id, index, text: `${ask.label}の向き（${DIRECTION_PAIRS[ask.direction].join('・')}）` })
        }
      })
    } else if (q.type === 'journal') {
      for (const item of missingInputs(q, response)) issues.push({ questionId: q.id, index: 0, text: `${shortTitle(q)}　${item}` })
    }
  }
  return issues
}

/** まだ何も入れていない最初の欄（「この欄へ」で移る先）。すべて入れていれば null */
export function firstUnanswered(score: SetScore): { questionId: string; index: number } | null {
  const unit = score.units.find((u) => !u.answered)
  return unit ? { questionId: unit.questionId, index: unit.index } : null
}

/** 落とした欄を論点ごとに数える（多い順）。結果画面の「この論点を練習する」に使う */
export function missedByTopic(
  sets: readonly ExamSet[],
  scores: readonly SetScore[],
): { topic: string; count: number }[] {
  const topicOf = new Map<string, string>()
  for (const s of sets) for (const q of s.questions) topicOf.set(q.id, q.topic)
  const counts = new Map<string, number>()
  for (const score of scores) {
    for (const u of score.units) {
      if (u.correct) continue
      const topic = topicOf.get(u.questionId)
      if (topic === undefined) continue
      counts.set(topic, (counts.get(topic) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .map(([topic, count]) => ({ topic, count }))
    .sort((a, b) => b.count - a.count || a.topic.localeCompare(b.topic))
}

/** セットIDの大問の部分（S3 → '3'、S41 → '4-1'） */
export function partOfSetId(id: string): SetPart | null {
  const m = /^S(1|2|3|41|42|5)-\d{3}$/.exec(id)
  if (!m) return null
  const code = m[1] as string
  return code === '41' ? '4-1' : code === '42' ? '4-2' : (code as SetPart)
}

/** 模試用のセットか（番号が101以上） */
export function isMockSetId(id: string): boolean {
  const m = /^S(?:1|2|3|41|42|5)-(\d{3})$/.exec(id)
  return m !== null && Number(m[1]) >= 101
}

/** 本試験の大問の順 */
export const PART_ORDER: readonly SetPart[] = ['1', '2', '3', '4-1', '4-2', '5']
