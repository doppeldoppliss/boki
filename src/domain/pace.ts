// 1日の目安（docs/plan.md 6章 #15）。受験日から逆算して、今日新しく解く問題数を出す。純粋関数。
import { daysBetween, isDue } from './leitner'
import type { CardState } from './leitner'
import type { Attempt } from './records'
import type { Question } from './types'

/** 目標の期限：2027年3月中の合格（ネット試験は3月4日〜31日。4月からは出題区分表が変わる） */
export const GOAL_DAY = '2027-03-31'
/** 仮の受験日。落ちても3月中に受け直せる日 */
export const EXAM_DAY = '2027-03-14'
/**
 * 全問を一度解き終える期限。2月は一問一答の復習を軽くして、大問まるごと・模試（2/7・2/21・3/1ごろ）に時間を回す
 * （docs/plan.md 6章 #15。2026-12-07 に2月14日から前倒し）
 */
export const LAP_DAY = '2027-01-31'

export interface DailyPace {
  /** 今日新しく解く問題の目安（一巡し終えていれば 0） */
  newTarget: number
  /** 今日初めて解いた問題の数 */
  newDone: number
  /** まだ一度も解いていない問題の数 */
  unseen: number
  /** 一巡の期限にしている日（1月31日を過ぎたら受験日、それも過ぎたら3月31日） */
  deadline: string
}

/** 期限に使う日。3月31日を過ぎたら null */
export function paceDeadline(today: string): string | null {
  for (const day of [LAP_DAY, EXAM_DAY, GOAL_DAY]) {
    if (today <= day) return day
  }
  return null
}

/**
 * 今日の目安を出す。目安は「今日の始まりの時点で、まだ解いていなかった問題」を期限までの日数（今日と期限の日をふくむ）で割り、切り上げた数。
 * 今日解いた分で目安が減っていかないように、今日初めて解いた問題は「今日の始まりには未着手だった」として数える。
 */
export function dailyPace(
  pool: readonly Question[],
  cards: ReadonlyMap<string, CardState>,
  attempts: readonly Attempt[],
  today: string,
): DailyPace | null {
  const deadline = paceDeadline(today)
  if (deadline === null) return null
  const ids = new Set(pool.map((q) => q.id))
  // 問題ごとに、初めて解いた学習日
  const firstDay = new Map<string, string>()
  for (const a of attempts) {
    if (!ids.has(a.questionId)) continue
    const known = firstDay.get(a.questionId)
    if (known === undefined || a.day < known) firstDay.set(a.questionId, a.day)
  }
  const unseen = pool.filter((q) => !cards.has(q.id)).length
  const newDone = [...firstDay.values()].filter((day) => day === today).length
  const atStart = unseen + newDone
  const days = daysBetween(today, deadline) + 1
  return { newTarget: Math.ceil(atStart / days), newDone, unseen, deadline }
}

/** 解く画面に出す、今日の分の進み具合 */
export interface DayProgress {
  /** 期日の来た復習の残り（出題の範囲の中で数える） */
  dueLeft: number
  /** 今日初めて解いた問題の数 */
  newDone: number
  /** 今日新しく解く問題の目安 */
  newTarget: number
}

/**
 * 1問解いたあとの進み具合。prev は解く前の復習箱の状態（初めての問題なら undefined）、card は解いたあとの状態。
 * - 期日の来ていた問題を解いて期日が先に延びたら、復習の残りを1つ減らす（まちがえても翌日に延びるので減る）
 * - 初めて解いた問題なら、今日の新しい問題を1つ増やす
 */
export function progressAfter(progress: DayProgress, prev: CardState | undefined, card: CardState, today: string, rev: number): DayProgress {
  if (!prev) return { ...progress, newDone: progress.newDone + 1 }
  if (isDue(prev, today, rev) && !isDue(card, today, rev)) return { ...progress, dueLeft: Math.max(0, progress.dueLeft - 1) }
  return progress
}

/** その1問で、今日の区切りに届いたか：review＝復習が終わった、goal＝復習も新しい問題の目安も終わった */
export function dayMilestone(before: DayProgress, after: DayProgress): 'review' | 'goal' | null {
  const done = (p: DayProgress) => p.dueLeft === 0 && p.newDone >= p.newTarget
  if (!done(before) && done(after)) return 'goal'
  if (before.dueLeft > 0 && after.dueLeft === 0) return 'review'
  return null
}
