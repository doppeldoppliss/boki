// 学習記録の集計（正答率・苦手論点・復習箱の内訳）。純粋関数。
import { examPartsOf } from './examPart'
import type { ExamPart } from './examPart'
import { addDays, daysBetween, isDue } from './leitner'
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

/**
 * 各問題をはじめて解いたときの解答だけを返す（並びは古い順。問題がなくなった記録は数えない）。
 * 初見正答率に使う。復習で同じ問題を解いた分は、問題を覚えたぶん高めに出るので混ぜない（本番は毎回はじめての問題）。
 * 問題が修正されて rev が上がっても、はじめての解答は変えない（一度見た問題には変わりないため）。
 */
export function firstAttempts(attempts: readonly Attempt[], questionById: ReadonlyMap<string, Question>): Attempt[] {
  const first = new Map<string, Attempt>()
  for (const a of attempts) {
    if (!questionById.has(a.questionId)) continue
    const known = first.get(a.questionId)
    if (!known || a.answeredAt < known.answeredAt) first.set(a.questionId, a)
  }
  return [...first.values()].sort((x, y) => (x.answeredAt < y.answeredAt ? -1 : x.answeredAt > y.answeredAt ? 1 : 0))
}

/** 採点のあとに出す「この問題の、これまでの結果」で、並べる印の数 */
export const PAST_MARKS_LIMIT = 5

const PAST_MARKS: Record<Attempt['result'], string> = { correct: '○', wrong: '×', unknown: '？' }

/**
 * 採点のあとに出す1行：この問題を何回目に解いたか、これまでの結果、前に解いた日（過去問道場の「前回の結果」にあたる）。
 * past は、いま解いた分より前の、この問題の解答（並びは問わない）。today はいま解いた学習日。
 * はじめての問題なら、そう伝える（初見正答率に入る1問なので）。
 */
export function pastRecordText(past: readonly Attempt[], today: string): string {
  if (past.length === 0) return 'この問題をはじめて解きました。'
  const sorted = [...past].sort((x, y) => (x.answeredAt < y.answeredAt ? -1 : x.answeredAt > y.answeredAt ? 1 : 0))
  const shown = sorted.slice(-PAST_MARKS_LIMIT)
  const marks = `${sorted.length > shown.length ? '…' : ''}${shown.map((a) => PAST_MARKS[a.result]).join('')}`
  const days = daysBetween(sorted[sorted.length - 1]!.day, today)
  const when = days <= 0 ? '今日' : days === 1 ? '昨日' : `${days}日前`
  return `この問題は${past.length + 1}回目（これまで ${marks}・前回は${when}）`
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

/**
 * 論点ごとの定着度（過去問道場の網羅度とトロフィーにあたる）。解いた量ではなく、どこが不安定かを見せる。
 * - unseen：まだ解いていない
 * - shaky：箱1〜2（まちがえたばかり・はじめて正解したばかり）。問題が修正されて出し直しになった問題もここ
 * - settling：箱3〜5（7日以上あけても正解できた）
 * - mastered：習得（30日あけても正解できた）
 */
export interface Mastery {
  unseen: number
  shaky: number
  settling: number
  mastered: number
}

export function masteryByTopic(pool: readonly Question[], cards: ReadonlyMap<string, CardState>): Map<string, Mastery> {
  const result = new Map<string, Mastery>()
  for (const q of pool) {
    const current = result.get(q.topic) ?? { unseen: 0, shaky: 0, settling: 0, mastered: 0 }
    const card = cards.get(q.id)
    if (!card) current.unseen++
    else if (card.rev !== q.meta.rev || card.box <= 2) current.shaky++
    else if (card.mastered) current.mastered++
    else current.settling++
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

/** 論点ごとの正答率・苦手の判定に使う、論点ごとの直近の解答の回数 */
export const TOPIC_RECENT_LIMIT = 20

/**
 * 論点ごとに、直近の解答を新しいほうから perTopic 回まで返す（並びは古い順）。
 * 同じ問題を同じ学習日に2回以上解いたときは、その日の1回目だけを数える（recentAttempts と同じ）。
 * 全体の直近200回で切ると、論点が多いので1論点あたりの回数が足りなくなるため、論点ごとに切る。
 */
export function recentAttemptsByTopic(
  attempts: readonly Attempt[],
  questionById: ReadonlyMap<string, Question>,
  perTopic: number = TOPIC_RECENT_LIMIT,
): Attempt[] {
  const firsts = recentAttempts(attempts, questionById, Number.POSITIVE_INFINITY)
  const byTopic = new Map<string, Attempt[]>()
  for (const a of firsts) {
    const topic = questionById.get(a.questionId)?.topic
    if (topic === undefined) continue
    const list = byTopic.get(topic) ?? []
    list.push(a)
    byTopic.set(topic, list)
  }
  const kept = new Set([...byTopic.values()].flatMap((list) => list.slice(-perTopic)))
  return firsts.filter((a) => kept.has(a))
}

/** これから来る復習の数（今日の分は入れない） */
export interface DueForecast {
  /** 明日、期日が来る問題 */
  tomorrow: number
  /** 明日から7日以内に期日が来る問題（明日の分も含む） */
  week: number
}

export function dueForecast(pool: readonly Question[], cards: ReadonlyMap<string, CardState>, today: string): DueForecast {
  const result: DueForecast = { tomorrow: 0, week: 0 }
  const tomorrow = addDays(today, 1)
  const weekEnd = addDays(today, 7)
  for (const q of pool) {
    const card = cards.get(q.id)
    // 今日の復習に入る問題（修正された問題も）は数えない
    if (!card || isDue(card, today, q.meta.rev)) continue
    // 習得済みの問題も、直前の総ざらいの期間には復習に入る（docs/plan.md 6章64）ので、その日に出るかを isDue で見る
    if (isDue(card, tomorrow, q.meta.rev)) result.tomorrow++
    if (isDue(card, weekEnd, q.meta.rev)) result.week++
  }
  return result
}

/** 1週間に1日までは、休んでも続けた日数が切れない（休んだ日どうしは7日以上あける） */
export const STREAK_REST_GAP = 7

export interface Streak {
  /** 続けて解いた日数（休んでよい日は数えない） */
  days: number
  /** 今日もう解いたか */
  today: boolean
}

/**
 * 続けて解いた日数。今日まだ解いていなくても、昨日まで続いていれば切れていない（今日は終わっていないため）。
 * 1日だけの休みは、前の休みから7日以上あいていれば、切れずに続く。2日続けて休むと切れる。
 */
export function studyStreak(studyDays: Iterable<string>, today: string): Streak {
  const days = new Set(studyDays)
  const studiedToday = days.has(today)
  let cursor = studiedToday ? today : addDays(today, -1)
  let count = 0
  let lastRest: string | null = null
  for (;;) {
    if (days.has(cursor)) {
      count++
      cursor = addDays(cursor, -1)
      continue
    }
    const before = addDays(cursor, -1)
    const restAllowed = days.has(before) && (lastRest === null || daysBetween(cursor, lastRest) >= STREAK_REST_GAP)
    if (!restAllowed) break
    lastRest = cursor
    cursor = before
  }
  return { days: count, today: studiedToday }
}

export interface CalendarDay {
  day: string
  /** その日に解いた回数 */
  count: number
  /** 今日より先の日 */
  future: boolean
}

/** 学習カレンダー：今日をふくむ週までの weeks 週間を、月曜始まりの週ごとに並べる */
export function studyCalendar(attempts: readonly Attempt[], today: string, weeks = 5): CalendarDay[][] {
  const counts = new Map<string, number>()
  for (const a of attempts) counts.set(a.day, (counts.get(a.day) ?? 0) + 1)
  // 0＝日曜 … 6＝土曜。月曜始まりにずらす
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7
  const start = addDays(today, -weekday - (weeks - 1) * 7)
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const day = addDays(start, w * 7 + d)
      return { day, count: counts.get(day) ?? 0, future: day > today }
    }),
  )
}

/** まちがいノートに出す日数（今日をふくむ） */
export const MISTAKE_DAYS = 14

export interface Mistake {
  questionId: string
  result: Exclude<Attempt['result'], 'correct'>
  /** 最後に解いた学習日 */
  day: string
}

/**
 * まちがいノート：直近 days 日のうちに解いて、最後の解答がまちがい・わからないだった問題。
 * 最後に解いた日時が新しい順。そのあと正解した問題は入れない。
 */
export function recentMistakes(
  attempts: readonly Attempt[],
  questionById: ReadonlyMap<string, Question>,
  today: string,
  days: number = MISTAKE_DAYS,
): Mistake[] {
  const from = addDays(today, -(days - 1))
  const latest = new Map<string, Attempt>()
  for (const a of attempts) {
    if (!questionById.has(a.questionId)) continue
    const known = latest.get(a.questionId)
    if (!known || a.answeredAt > known.answeredAt) latest.set(a.questionId, a)
  }
  return [...latest.values()]
    .filter((a) => a.result !== 'correct' && a.day >= from && a.day <= today)
    .sort((x, y) => (x.answeredAt < y.answeredAt ? 1 : x.answeredAt > y.answeredAt ? -1 : 0))
    .map((a) => ({ questionId: a.questionId, result: a.result as Mistake['result'], day: a.day }))
}

/** 「くり返しまちがえる問題」に入れる、まちがえた日数 */
export const REPEAT_MISS_DAYS = 3

export interface RepeatedMiss {
  questionId: string
  /** まちがえた（「わからない」をふくむ）学習日の数 */
  missDays: number
  /** 最後にまちがえた学習日 */
  day: string
}

/**
 * くり返しまちがえる問題（docs/plan.md 6章63）：まちがえた（「わからない」をふくむ）学習日が min 日以上ある問題。
 * 同じ日に何度まちがえても1日と数える（その日の解き直しは、答えを見たあとなので）。
 * 最後にまちがえたあと、日を変えて2回正解していたら外す（もう解けている）。まちがえた日数の多い順、同じなら最後にまちがえた日の新しい順。
 * 復習箱は、まちがえるたびに箱1に戻すだけで、「何度も戻っている問題」は見えない。解説を読み直す・教科書に戻る問題を見つけるために出す
 */
export function repeatedMisses(
  attempts: readonly Attempt[],
  questionById: ReadonlyMap<string, Question>,
  min: number = REPEAT_MISS_DAYS,
): RepeatedMiss[] {
  const byQuestion = new Map<string, Attempt[]>()
  for (const a of attempts) {
    if (!questionById.has(a.questionId)) continue
    byQuestion.set(a.questionId, [...(byQuestion.get(a.questionId) ?? []), a])
  }
  const list: RepeatedMiss[] = []
  for (const [questionId, own] of byQuestion) {
    const missDays = new Set(own.filter((a) => a.result !== 'correct').map((a) => a.day))
    if (missDays.size < min) continue
    const day = [...missDays].sort().at(-1) as string
    const solvedDaysAfter = new Set(own.filter((a) => a.result === 'correct' && a.day > day).map((a) => a.day))
    if (solvedDaysAfter.size >= 2) continue
    list.push({ questionId, missDays: missDays.size, day })
  }
  return list.sort((x, y) => y.missDays - x.missDays || (x.day < y.day ? 1 : x.day > y.day ? -1 : 0) || x.questionId.localeCompare(y.questionId))
}
