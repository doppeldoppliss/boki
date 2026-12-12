// 1日の目安（docs/plan.md 6章 #15）。受験日から逆算して、今日はじめて正解する問題数を出す。純粋関数。
// 2026-12-09 から、「新しく見た問題」ではなく「一度でも正解した問題」で数える（まちがえた問題は、復習で正解したときに進む）
import { addDays, isDue, daysBetween } from './leitner'
import type { CardState } from './leitner'
import type { Attempt } from './records'
import { unitKey } from './sisters'
import type { SisterUnits } from './sisters'
import type { Question } from './types'

/** 目標の期限：2027年3月中の合格（ネット試験は3月4日〜31日。4月からは出題区分表が変わる） */
export const GOAL_DAY = '2027-03-31'
/**
 * 1回目の受験日。3月8日〜13日に予約する（docs/plan.md 1章）。予約するまでは、その幅の最後の日を仮に置く。
 * 予約したら、その日に書きかえて EXAM_DAY_TENTATIVE を false にする
 */
export const EXAM_DAY = '2027-03-13'
/** EXAM_DAY がまだ仮の日（予約前）か */
export const EXAM_DAY_TENTATIVE = true
/**
 * 全問を一度解き終える期限。2月は一問一答の復習を軽くして、大問まるごと・模試（2/7・2/21・3/1ごろ）に時間を回す
 * （docs/plan.md 6章 #15。2026-12-07 に2月14日から前倒し）
 */
export const LAP_DAY = '2027-01-31'
/**
 * 1月31日までに一巡できなかったときに、追いつく期限：受験日の3週間前（3月13日に受けるなら2月20日）。
 * 以前は1月31日を過ぎると期限が受験日そのものになり、遅れているほど1日の目安がゆるんで、未正解を残したまま受験日になった
 * （2026-12-12。docs/plan.md 6章63）。受験日（EXAM_DAY）を書きかえると、この日も動く
 */
export const CATCH_UP_DAYS_BEFORE_EXAM = 21
export const CATCH_UP_DAY = addDays(EXAM_DAY, -CATCH_UP_DAYS_BEFORE_EXAM)

export interface DailyPace {
  /** 今日はじめて正解する問題の目安（全問を一度は正解していれば 0） */
  target: number
  /** 今日はじめて正解した問題の数 */
  done: number
  /** まだ一度も正解していない問題の数（まだ解いていない問題もふくむ） */
  unsolved: number
  /** 一巡の期限にしている日（1月31日を過ぎたら受験日の3週間前、それを過ぎたら受験日、それも過ぎたら3月31日） */
  deadline: string
}

/** 期限に使う日。3月31日を過ぎたら null */
export function paceDeadline(today: string): string | null {
  for (const day of [LAP_DAY, CATCH_UP_DAY, EXAM_DAY, GOAL_DAY]) {
    if (today <= day) return day
  }
  return null
}

/**
 * 1つの問題（姉妹問題は組）の記録から、「はじめて正解した」と数える学習日（まだなら null）。
 * その日にまちがえた・「わからない」にした（＝答えを見た）あとの正解は数えない。答えを覚えているだけかもしれないため。
 * 翌日以降の復習で正解したときに数える（2026-12-09。docs/plan.md 6章15）
 */
export function firstSolveDay(attempts: readonly Attempt[]): string | null {
  const sorted = [...attempts].sort((x, y) => (x.answeredAt < y.answeredAt ? -1 : x.answeredAt > y.answeredAt ? 1 : 0))
  const missed = new Set<string>()
  for (const a of sorted) {
    if (a.result !== 'correct') missed.add(a.day)
    else if (!missed.has(a.day)) return a.day
  }
  return null
}

/** 一度でも正解した問題と、はじめて正解したと数える学習日（範囲にない問題の記録は数えない。数え方は firstSolveDay） */
export function firstCorrectDays(pool: readonly Question[], attempts: readonly Attempt[]): Map<string, string> {
  const ids = new Set(pool.map((q) => q.id))
  const byQuestion = new Map<string, Attempt[]>()
  for (const a of attempts) {
    if (!ids.has(a.questionId)) continue
    byQuestion.set(a.questionId, [...(byQuestion.get(a.questionId) ?? []), a])
  }
  const firstDay = new Map<string, string>()
  for (const [id, list] of byQuestion) {
    const day = firstSolveDay(list)
    if (day !== null) firstDay.set(id, day)
  }
  return firstDay
}

/** 一度でも正解した（と数える）問題。姉妹問題の組は組の鍵（unitKey）で返す。出題で、まだ正解していない問題を先に出すのに使う */
export function solvedUnitKeys(attempts: readonly Attempt[], units?: SisterUnits): Set<string> {
  const byUnit = new Map<string, Attempt[]>()
  for (const a of attempts) {
    const key = unitKey(units, a.questionId)
    byUnit.set(key, [...(byUnit.get(key) ?? []), a])
  }
  return new Set([...byUnit].filter(([, list]) => firstSolveDay(list) !== null).map(([key]) => key))
}

/**
 * 今日の目安を出す。目安は「今日の始まりの時点で、まだ一度も正解していなかった問題」を期限までの日数（今日と期限の日をふくむ）で割り、切り上げた数。
 * 今日正解した分で目安が減っていかないように、今日はじめて正解した問題は「今日の始まりには未正解だった」として数える。
 * 一度正解した問題をあとでまちがえても、未正解には戻さない（覚えているかは復習箱と定着度で見る。目安が日によって上下しないように）
 */
export function dailyPace(pool: readonly Question[], attempts: readonly Attempt[], today: string): DailyPace | null {
  const deadline = paceDeadline(today)
  if (deadline === null) return null
  const firstDay = firstCorrectDays(pool, attempts)
  const unsolved = pool.length - firstDay.size
  const done = [...firstDay.values()].filter((day) => day === today).length
  const atStart = unsolved + done
  const days = daysBetween(today, deadline) + 1
  return { target: Math.ceil(atStart / days), done, unsolved, deadline }
}

/** 解く画面に出す、今日の分の進み具合 */
export interface DayProgress {
  /** 期日の来た復習の残り（出題の範囲の中で数える） */
  dueLeft: number
  /** 今日はじめて正解した問題の数 */
  done: number
  /** 今日はじめて正解する問題の目安 */
  target: number
}

/**
 * 1問解いたあとの進み具合。prev は解く前の復習箱の状態（初めての問題なら undefined）、card は解いたあとの状態。
 * firstSolve は、この1問ではじめて正解したか（新しい問題を正解した・前にまちがえた問題を正解した）。
 * - 期日の来ていた問題を解いて期日が先に延びたら、復習の残りを1つ減らす（まちがえても翌日に延びるので減る）
 * - はじめて正解したら、今日の正解を1つ増やす
 */
export function progressAfter(
  progress: DayProgress,
  prev: CardState | undefined,
  card: CardState,
  today: string,
  rev: number,
  firstSolve: boolean,
): DayProgress {
  const done = firstSolve ? progress.done + 1 : progress.done
  const dueLeft = prev && isDue(prev, today, rev) && !isDue(card, today, rev) ? Math.max(0, progress.dueLeft - 1) : progress.dueLeft
  return { ...progress, done, dueLeft }
}

/** その1問で、今日の区切りに届いたか：review＝復習が終わった、goal＝復習も新しい問題の目安も終わった */
export function dayMilestone(before: DayProgress, after: DayProgress): 'review' | 'goal' | null {
  const done = (p: DayProgress) => p.dueLeft === 0 && p.done >= p.target
  if (!done(before) && done(after)) return 'goal'
  if (before.dueLeft > 0 && after.dueLeft === 0) return 'review'
  return null
}
