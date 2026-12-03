// 出題する問題を選ぶ純粋ロジック。乱数は外から渡す（テストで結果を固定できるように）。
import { isDue } from './leitner'
import type { CardState } from './leitner'
import type { SetupOptions } from './records'
import type { Question } from './types'

/** 1回の「今日の復習」で出す上限 */
export const REVIEW_LIMIT = 50

/** 並べ替えた新しい配列を返す（元の配列は変えない） */
export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const a = result[i] as T
    result[i] = result[j] as T
    result[j] = a
  }
  return result
}

/** 出題してよい問題（verified。includeDraft なら draft も） */
export function playable(questions: readonly Question[], includeDraft: boolean): Question[] {
  return questions.filter((q) => q.status === 'verified' || (includeDraft && q.status === 'draft'))
}

/** 今日の復習の対象（期日が来た問題） */
export function dueQuestions(
  pool: readonly Question[],
  cards: ReadonlyMap<string, CardState>,
  today: string,
): Question[] {
  return pool.filter((q) => {
    const card = cards.get(q.id)
    return card !== undefined && isDue(card, today, q.meta.rev)
  })
}

/** 「今日の復習」：期日が古い順に上限まで選び、順番は混ぜる */
export function pickForReview(
  pool: readonly Question[],
  cards: ReadonlyMap<string, CardState>,
  today: string,
  random: () => number = Math.random,
): Question[] {
  const due = dueQuestions(pool, cards, today).sort((a, b) =>
    (cards.get(a.id)?.dueDay ?? '').localeCompare(cards.get(b.id)?.dueDay ?? ''),
  )
  return shuffle(due.slice(0, REVIEW_LIMIT), random)
}

/** 出題設定に合う問題 */
export function matchSetup(pool: readonly Question[], options: SetupOptions): Question[] {
  const topics = new Set(options.topics)
  return pool.filter(
    (q) => topics.has(q.topic) && !(options.excludeRevised && q.revision2027 !== null),
  )
}

/**
 * 「問題を選ぶ」（問数を決めない出題）：設定に合う問題から、次に出す1問を選ぶ。
 * - この出題の中で出した回数が少ない問題を先に出す（全問を一巡してから2周目に入る）
 * - 回数が同じなら、次の優先順で選ぶ：
 *   1) 復習の期日が来た問題  2) まだ解いていない問題  3) 期日前の問題（箱が小さい順）  4) 習得した問題
 *   （2周目以降は、この出題で間違えた問題＝箱1 が先に来る）
 * - 優先度も同じなら、乱数で選ぶ
 * - 直前に出した問題は、ほかに問題があるかぎり続けて出さない
 * 設定に合う問題が1問もなければ null。
 */
export function pickNext(
  pool: readonly Question[],
  cards: ReadonlyMap<string, CardState>,
  options: SetupOptions,
  today: string,
  /** この出題でこれまでに出した問題のID（出した順） */
  asked: readonly string[],
  random: () => number = Math.random,
): Question | null {
  const matched = matchSetup(pool, options)
  const last = asked[asked.length - 1]
  const candidates = matched.length > 1 ? matched.filter((q) => q.id !== last) : matched

  const times = new Map<string, number>()
  for (const id of asked) times.set(id, (times.get(id) ?? 0) + 1)
  const rank = (q: Question): number => {
    const card = cards.get(q.id)
    if (!card) return 10
    if (isDue(card, today, q.meta.rev)) return 0
    if (card.mastered) return 30
    return 20 + card.box
  }

  const [first] = shuffle(candidates, random)
    .map((q) => ({ q, times: times.get(q.id) ?? 0, rank: rank(q) }))
    .sort((a, b) => a.times - b.times || a.rank - b.rank)
  return first?.q ?? null
}

/** いま何周目か（その位置の問題が、この出題の中で何回目の出題か） */
export function lapNumber(questionIds: readonly string[], index: number): number {
  const id = questionIds[index]
  if (id === undefined) return 1
  let lap = 0
  for (let i = 0; i <= index; i++) if (questionIds[i] === id) lap++
  return lap
}
