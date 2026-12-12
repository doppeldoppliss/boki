// 5段階の復習箱（docs/spec.md「復習の仕組み」＋ docs/plan.md 2章D）。画面にも保存にも依存しない純粋関数。
import { EXAM_DAY, GOAL_DAY } from './examDay'

export type Box = 1 | 2 | 3 | 4 | 5

/** 箱ごとの「次に出すまでの日数」 */
export const BOX_INTERVAL_DAYS: Record<Box, number> = { 1: 1, 2: 3, 3: 7, 4: 14, 5: 30 }

/** 初めて解いて正解した問題を入れる箱（7日後に出す） */
export const FIRST_CORRECT_BOX: Box = 3

/** 日付の切り替え時刻。午前4時までは前の日として扱う（夜更かし学習が翌日扱いにならないように） */
export const DAY_START_HOUR = 4

/** 問題1問ぶんの復習の状態 */
export interface CardState {
  questionId: string
  /** 最後に解いたときの問題の版（meta.rev）。問題が修正されたら出し直す */
  rev: number
  box: Box
  /** 次に復習する学習日（YYYY-MM-DD）。この日以降に出題する */
  dueDay: string
  /** 箱5で正解して「習得」になったか */
  mastered: boolean
  /** 最後に解いた日時（ISO形式） */
  lastAnsweredAt: string
}

/** 学習日（YYYY-MM-DD）。端末の現地時間で、午前4時に日付が変わる */
export function studyDay(now: Date): string {
  const shifted = new Date(now.getTime() - DAY_START_HOUR * 60 * 60 * 1000)
  const y = shifted.getFullYear()
  const m = String(shifted.getMonth() + 1).padStart(2, '0')
  const d = String(shifted.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** 学習日に日数を足す */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** 2つの学習日の差（to − from）を日数で返す */
export function daysBetween(from: string, to: string): number {
  const ms = new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()
  return Math.round(ms / (24 * 60 * 60 * 1000))
}

export interface AnswerEvent {
  questionId: string
  /** いまの問題の版 */
  rev: number
  /** 正解したか。「わからない」は不正解と同じ */
  correct: boolean
  now: Date
}

/**
 * 解答の結果から、次の復習の状態を決める。
 * - 不正解・わからない：期日に関係なく箱1へ（翌日に出す）
 * - 初めて解く（または問題が修正された）：正解なら箱3（7日後）から始める
 *   （2026-12-08 本人の希望で箱2＝3日後から変更。復習が出題の大半を占めて、同じ問題ばかりに感じるため。docs/plan.md 6章40）
 * - 期日より前に解いて正解：箱は進めない（詰め込みで箱が上がるのを防ぐ）
 * - 期日以降に正解：次の箱へ。箱5で正解したら「習得」
 */
export function applyAnswer(prev: CardState | undefined, event: AnswerEvent): CardState {
  const today = studyDay(event.now)
  const base = {
    questionId: event.questionId,
    rev: event.rev,
    lastAnsweredAt: event.now.toISOString(),
  }

  if (!event.correct) {
    return { ...base, box: 1, dueDay: addDays(today, BOX_INTERVAL_DAYS[1]), mastered: false }
  }
  if (!prev || prev.rev !== event.rev) {
    return { ...base, box: FIRST_CORRECT_BOX, dueDay: addDays(today, BOX_INTERVAL_DAYS[FIRST_CORRECT_BOX]), mastered: false }
  }
  if (prev.mastered || today < prev.dueDay) {
    return { ...base, box: prev.box, dueDay: prev.dueDay, mastered: prev.mastered }
  }
  if (prev.box === 5) {
    return { ...base, box: 5, dueDay: prev.dueDay, mastered: true }
  }
  const box = (prev.box + 1) as Box
  return { ...base, box, dueDay: addDays(today, BOX_INTERVAL_DAYS[box]), mastered: false }
}

/** 直前の総ざらいを始める日：受験日のこの日数前から */
export const SWEEP_DAYS = 14
/** 直前の総ざらいで出す問題：受験日の前日の時点で、最後に解いてからこの日数より長くあいている習得済みの問題 */
export const SWEEP_STALE_DAYS = 28

/**
 * 直前の総ざらい（2026-12-12 本人の判断。docs/plan.md 6章64）。習得した問題は二度と復習に出ないので、
 * 12月〜1月に習得した問題は、1か月以上見ないまま受験日になる。受験日の14日前から、習得済みでしばらく解いていない問題を復習に出す。
 *
 * 返すのは「最後に解いた学習日がこの日以前の、習得済みの問題を復習に出す」という日。総ざらいの期間でなければ null。
 * - 1日目にまとめて出ないよう、古い順に少しずつ出す：受験日の14日前は「受験日の47日前までに解いたきり」の問題だけ、
 *   そこから1日に1.5日分ずつ新しいほうへ広げ、前日には「受験日の28日前までに解いたきり」の問題まで出す
 * - 受験日とそのあと（受け直しまで。3月31日まで）は、今日から数えて28日以上解いていない問題を出す
 * - 正解しても習得のまま（解いた日が新しくなるので、もう出ない）。まちがえたら箱1に戻り、翌日からふつうの復習に出る
 */
export function sweepStaleDay(today: string, examDay: string = EXAM_DAY, goalDay: string = GOAL_DAY): string | null {
  const left = daysBetween(today, examDay)
  if (left > SWEEP_DAYS || today > goalDay) return null
  if (left <= 0) return addDays(today, -SWEEP_STALE_DAYS)
  return addDays(examDay, -SWEEP_STALE_DAYS - Math.floor(((left - 1) * 3) / 2))
}

/**
 * 今日の復習に出すか。問題が修正されていたら、習得済みでも出し直す。
 * 習得済みの問題は、直前の総ざらいの期間に、しばらく解いていないものだけ出す（sweepStaleDay）
 */
export function isDue(card: CardState, today: string, currentRev: number): boolean {
  if (card.rev !== currentRev) return true
  if (!card.mastered) return card.dueDay <= today
  const stale = sweepStaleDay(today)
  return stale !== null && studyDay(new Date(card.lastAnsweredAt)) <= stale
}
