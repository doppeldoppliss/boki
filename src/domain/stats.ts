// 学習記録の集計（正答率・苦手論点・復習箱の内訳）。純粋関数。
import { examPartsOf } from './examPart'
import type { ExamPart } from './examPart'
import { isDue } from './leitner'
import type { CardState } from './leitner'
import type { Attempt } from './records'
import type { Field, Question } from './types'

export interface Accuracy {
  /** 解いた回数（「わからない」も含む） */
  attempts: number
  correct: number
}

/** 正答率（0〜1）。まだ解いていなければ null */
export function rate(a: Accuracy): number | null {
  return a.attempts === 0 ? null : a.correct / a.attempts
}

/** 苦手と判定する基準：合格ライン70％未満で、5回以上解いている論点 */
export const WEAK_RATE = 0.7
export const WEAK_MIN_ATTEMPTS = 5

function tally<K>(
  attempts: readonly Attempt[],
  questionById: ReadonlyMap<string, Question>,
  keyOf: (q: Question) => K,
): Map<K, Accuracy> {
  const result = new Map<K, Accuracy>()
  for (const attempt of attempts) {
    const q = questionById.get(attempt.questionId)
    if (!q) continue // 問題がなくなった記録は数えない
    const key = keyOf(q)
    const current = result.get(key) ?? { attempts: 0, correct: 0 }
    current.attempts++
    if (attempt.result === 'correct') current.correct++
    result.set(key, current)
  }
  return result
}

export function accuracyByTopic(
  attempts: readonly Attempt[],
  questionById: ReadonlyMap<string, Question>,
): Map<string, Accuracy> {
  return tally(attempts, questionById, (q) => q.topic)
}

export function accuracyByField(
  attempts: readonly Attempt[],
  questionById: ReadonlyMap<string, Question>,
): Map<Field, Accuracy> {
  return tally(attempts, questionById, (q) => q.field)
}

/** 大問ごとの正答率。2つ以上の大問の練習になる問題（第1問と第3問など）は、それぞれの大問に数える */
export function accuracyByPart(
  attempts: readonly Attempt[],
  questionById: ReadonlyMap<string, Question>,
): Map<ExamPart, Accuracy> {
  const result = new Map<ExamPart, Accuracy>()
  for (const attempt of attempts) {
    const q = questionById.get(attempt.questionId)
    if (!q) continue
    for (const part of examPartsOf(q)) {
      const current = result.get(part) ?? { attempts: 0, correct: 0 }
      current.attempts++
      if (attempt.result === 'correct') current.correct++
      result.set(part, current)
    }
  }
  return result
}

/** 直近の正答率に使う解答の回数（1日に新しい問題7問と復習を解いて、およそ1週間分） */
export const RECENT_LIMIT = 200

/**
 * 直近の解答を、新しいほうから limit 回まで返す（並びは古い順）。
 * - 同じ問題を同じ学習日に2回以上解いたときは、その日の1回目だけを数える
 *   （解説を読んだ直後の解き直しで正答率が高く出ないように）
 * - 問題がなくなった記録は数えない
 */
export function recentAttempts(
  attempts: readonly Attempt[],
  questionById: ReadonlyMap<string, Question>,
  limit: number = RECENT_LIMIT,
): Attempt[] {
  const seen = new Set<string>()
  const firsts: Attempt[] = []
  for (const a of [...attempts].sort((x, y) => (x.answeredAt < y.answeredAt ? -1 : x.answeredAt > y.answeredAt ? 1 : 0))) {
    if (!questionById.has(a.questionId)) continue
    const key = `${a.day}\u0000${a.questionId}`
    if (seen.has(key)) continue
    seen.add(key)
    firsts.push(a)
  }
  return firsts.slice(-limit)
}

/** 全体の正答率（「わからない」も不正解として数える） */
export function accuracyOf(attempts: readonly Attempt[]): Accuracy {
  return { attempts: attempts.length, correct: attempts.filter((a) => a.result === 'correct').length }
}

/** 苦手論点の id を、正答率の低い順に返す */
export function weakTopics(byTopic: ReadonlyMap<string, Accuracy>): string[] {
  return [...byTopic.entries()]
    .filter(([, a]) => a.attempts >= WEAK_MIN_ATTEMPTS && a.correct / a.attempts < WEAK_RATE)
    .sort(([, a], [, b]) => a.correct / a.attempts - b.correct / b.attempts)
    .map(([topic]) => topic)
}

export interface BoxSummary {
  /** まだ解いていない問題 */
  unseen: number
  /** 箱1〜箱5の問題数（習得は含めない） */
  boxes: [number, number, number, number, number]
  mastered: number
  /** 今日の復習の対象 */
  due: number
}

/** 解いたことのある問題の数と、問題の数 */
export interface Coverage {
  solved: number
  total: number
}

/** 論点ごとに、何問のうち何問を解いたことがあるか（問題のない論点は入らない） */
export function coverageByTopic(pool: readonly Question[], cards: ReadonlyMap<string, CardState>): Map<string, Coverage> {
  const result = new Map<string, Coverage>()
  for (const q of pool) {
    const current = result.get(q.topic) ?? { solved: 0, total: 0 }
    current.total++
    if (cards.has(q.id)) current.solved++
    result.set(q.topic, current)
  }
  return result
}

export function summarizeBoxes(
  pool: readonly Question[],
  cards: ReadonlyMap<string, CardState>,
  today: string,
): BoxSummary {
  const summary: BoxSummary = { unseen: 0, boxes: [0, 0, 0, 0, 0], mastered: 0, due: 0 }
  for (const q of pool) {
    const card = cards.get(q.id)
    if (!card) {
      summary.unseen++
      continue
    }
    if (isDue(card, today, q.meta.rev)) summary.due++
    if (card.mastered) summary.mastered++
    else summary.boxes[card.box - 1] = (summary.boxes[card.box - 1] ?? 0) + 1
  }
  return summary
}
