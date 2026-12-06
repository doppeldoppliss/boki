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
