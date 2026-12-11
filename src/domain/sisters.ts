// 姉妹問題（data/sisters.json の組）を「1つの問題」として扱うための純粋関数（2026-12-08 本人の希望。docs/plan.md 6章41）。
// 保存する記録（復習箱・解答）は今までどおり問題ごと。読み込んだあとで、組の中でいちばん最近解いた問題の復習箱を、組の全問の状態として使う。
// 数（解いた問題・問題数・今日の目安）は組を1問と数え、出題は組から1問だけを出す。
import type { CardState } from './leitner'
import type { Attempt } from './records'
import type { Question } from './types'

/** 問題ID → 組の目印（組に入っていない問題は入れない） */
export type SisterUnits = ReadonlyMap<string, string>

export function buildSisterUnits(groups: readonly { id: string; questions: readonly string[] }[]): Map<string, string> {
  const units = new Map<string, string>()
  for (const g of groups) for (const id of g.questions) units.set(id, g.id)
  return units
}

/** 問題の「1問」としての目印（組に入っていなければ自分のID） */
export function unitKey(units: SisterUnits | undefined, questionId: string): string {
  return units?.get(questionId) ?? questionId
}

/**
 * 組で共有した復習箱。組の中でいちばん最近解いた問題の記録を、組のほかの問題にも当てる。
 * - questionId は元の記録（いちばん最近解いた問題）のまま残す（出題で、組のうち前回と別の問題を選ぶのに使う）
 * - rev は、組のどれかの問題が、その問題を最後に解いたあとで修正されていれば -1（組を「修正された問題」として出し直す。
 *   出題では前回と別の問題＝修正された側が先に出る）、そうでなければ当てる問題の版。
 *   以前は元の記録の問題だけを見ていたので、組で最後に解いたのが姉妹のほうだと、直した問題が出し直しにならなかった（2026-12-11。docs/plan.md 6章60）
 */
export function shareSisterCards(
  questions: readonly Question[],
  cards: ReadonlyMap<string, CardState>,
  units: SisterUnits,
): Map<string, CardState> {
  const result = new Map(cards)
  const revOf = new Map(questions.map((q) => [q.id, q.meta.rev]))
  const latest = new Map<string, CardState>()
  const staleUnits = new Set<string>()
  for (const card of cards.values()) {
    const key = units.get(card.questionId)
    if (key === undefined) continue
    if (card.rev !== (revOf.get(card.questionId) ?? card.rev)) staleUnits.add(key)
    const known = latest.get(key)
    if (!known || card.lastAnsweredAt > known.lastAnsweredAt) latest.set(key, card)
  }
  for (const q of questions) {
    const key = units.get(q.id)
    const source = key === undefined ? undefined : latest.get(key)
    if (!source || key === undefined) continue
    result.set(q.id, { ...source, rev: staleUnits.has(key) ? -1 : q.meta.rev })
  }
  return result
}

/** 数えるための問題の一覧（組からは、一覧で最初に出てくる1問だけを残す） */
export function unitPool(pool: readonly Question[], units: SisterUnits): Question[] {
  const seen = new Set<string>()
  return pool.filter((q) => {
    const key = unitKey(units, q.id)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** 解答の記録の問題IDを、組の代表（unitPool に残る問題）のIDに置きかえる（はじめて解いた日・初見の正答率を組で数えるため） */
export function unitAttempts(attempts: readonly Attempt[], pool: readonly Question[], units: SisterUnits): Attempt[] {
  const representative = new Map<string, string>()
  for (const q of unitPool(pool, units)) representative.set(unitKey(units, q.id), q.id)
  return attempts.map((a) => {
    const rep = representative.get(unitKey(units, a.questionId))
    return rep === undefined || rep === a.questionId ? a : { ...a, questionId: rep }
  })
}
