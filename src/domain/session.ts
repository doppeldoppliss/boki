// 出題する問題を選ぶ純粋ロジック。乱数は外から渡す（テストで結果を固定できるように）。
import { matchesParts, normalizeParts } from './examPart'
import { isDue, studyDay } from './leitner'
import type { CardState } from './leitner'
import type { SessionState, SetupOptions } from './records'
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

/**
 * 「今日の復習」：上限まで選び、順番は混ぜる。
 * 上限を超えるときは、箱の小さい問題（直前にまちがえた問題＝箱1）を先に、同じ箱なら期日の古い問題を先に選ぶ
 * （成績画面の「まちがえた問題は明日の復習に出ます」のとおり、前の日のまちがいが古い問題に押し出されないように）
 */
export function pickForReview(
  pool: readonly Question[],
  cards: ReadonlyMap<string, CardState>,
  today: string,
  random: () => number = Math.random,
): Question[] {
  const due = dueQuestions(pool, cards, today).sort((a, b) => {
    const ca = cards.get(a.id)
    const cb = cards.get(b.id)
    return (ca?.box ?? 1) - (cb?.box ?? 1) || (ca?.dueDay ?? '').localeCompare(cb?.dueDay ?? '')
  })
  return keepGroupsTogether(shuffle(due.slice(0, REVIEW_LIMIT), random), pool)
}

/**
 * 同じ資料（groupId）の問いが続けて出るように並べ直す。
 * グループの位置は、その中で最初に出てきた問いの位置。グループの中は order（問題データ）の順。
 */
export function keepGroupsTogether(list: readonly Question[], order: readonly Question[]): Question[] {
  const position = new Map(order.map((q, i) => [q.id, i]))
  const done = new Set<string>()
  const result: Question[] = []
  for (const q of list) {
    if (q.groupId === undefined) {
      result.push(q)
      continue
    }
    if (done.has(q.groupId)) continue
    done.add(q.groupId)
    const members = list.filter((m) => m.groupId === q.groupId)
    members.sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0))
    result.push(...members)
  }
  return result
}

/** 出題設定に合う問題（選んだ論点。大問を選んでいれば、そのどれかに当てはまる問題だけ） */
export function matchSetup(pool: readonly Question[], options: SetupOptions): Question[] {
  const topics = new Set(options.topics)
  return pool.filter(
    (q) =>
      topics.has(q.topic) &&
      !(options.excludeRevised && q.revision2027 !== null) &&
      matchesParts(q, options.parts),
  )
}

/**
 * 出題設定の初期値。前回の設定を引き継ぐ（出題できる問題がなくなった論点は外す）。
 * 前回の設定がないとき・前回の設定に合う問題が1問もないときは、問題のある論点をすべて選ぶ（大問のしぼり込みも外す）。
 * ホームの「すぐ始める」はこの設定でそのまま出題し、「範囲を選ぶ」画面はこの設定から選び直す。
 */
export function initialSetup(pool: readonly Question[], last?: SetupOptions): SetupOptions {
  const available = [...new Set(pool.map((q) => q.topic))]
  if (last) {
    const has = new Set(available)
    const parts = normalizeParts(last.parts)
    const options: SetupOptions = {
      topics: last.topics.filter((t) => has.has(t)),
      excludeRevised: last.excludeRevised,
      ...(parts.length > 0 ? { parts } : {}),
      ...(last.order ? { order: last.order } : {}),
    }
    if (matchSetup(pool, options).length > 0) return options
  }
  return { topics: available, excludeRevised: last?.excludeRevised ?? false, ...(last?.order ? { order: last.order } : {}) }
}

/**
 * 問数を決めない出題を新しく始める。最初の1問だけ選び、あとは1問解くたびに pickNext で選び足す。
 * 設定に合う問題が1問もなければ null。
 */
export function startEndless(
  pool: readonly Question[],
  cards: ReadonlyMap<string, CardState>,
  options: SetupOptions,
  now: Date,
  random: () => number = Math.random,
): SessionState | null {
  const first = pickNext(pool, cards, options, studyDay(now), [], random)
  if (!first) return null
  return { mode: 'custom', questionIds: [first.id], index: 0, results: [], startedAt: now.toISOString(), setup: options }
}

/**
 * 「範囲を選ぶ」「すぐ始める」（問数を決めない出題）：設定に合う問題から、次に出す1問を選ぶ。
 * - この出題の中で出した回数が少ない問題を先に出す（全問を一巡してから2周目に入る）
 * - 回数が同じなら、次の優先順で選ぶ：
 *   1) 復習の期日が来た問題  2) まだ解いていない問題  3) 期日前の問題（箱が小さい順）  4) 習得した問題
 *   （2周目以降は、この出題で間違えた問題＝箱1 が先に来る）
 * - まだ解いていない問題は、ふだんは範囲の中からばらばらに出す（同じ論点ばかり続いて飽きないように）。
 *   options.order が 'topic' のときは、論点の並び（pool の中で先に出てくる論点）の上から出す（基礎から順に進めたいとき）
 * - 優先度も同じなら、乱数で選ぶ
 * - 直前に出した問題は、ほかに問題があるかぎり続けて出さない
 * - 同じ資料（groupId）の問いは、問題データの順に続けて出す。資料の問いをすべて出し終えるまで、ほかの問題をはさまない
 * - ただし、今日の分（期日が来た問題・まだ解いていない問題）が残っているあいだは、資料の中でも今日の分の問いだけを出す
 *   （期日前の問いまでまとめて出すと、1日の量がほぼ倍になり、期日前に解いても箱が進まないため。どの問いも資料だけで解ける）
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
  const timesOf = (q: Question): number => times.get(q.id) ?? 0

  const rank = (q: Question): number => {
    const card = cards.get(q.id)
    if (!card) return 10
    if (isDue(card, today, q.meta.rev)) return 0
    if (card.mastered) return 30
    return 20 + card.box
  }
  /** 論点の並び（pool の中で最初に出てくる順）。まだ解いていない問題だけ、これで並べる */
  const topicRank = new Map<string, number>()
  for (const q of pool) if (!topicRank.has(q.topic)) topicRank.set(q.topic, topicRank.size)
  const order = (q: Question, rankOfQ: number): number => (options.order === 'topic' && rankOfQ === 10 ? (topicRank.get(q.topic) ?? 0) : 0)
  /** 今日の分（期日が来た問題・まだ解いていない問題） */
  const forToday = (q: Question): boolean => rank(q) <= 10

  // 直前の問題と同じ資料の問いが残っていれば、その続きを出す
  const lastQuestion = matched.find((q) => q.id === last)
  if (lastQuestion?.groupId !== undefined) {
    const groupId = lastQuestion.groupId
    const rest = matched.filter((q) => q.groupId === groupId && q.id !== last && timesOf(q) < timesOf(lastQuestion))
    const todays = rest.find(forToday)
    if (todays) return todays
    // ほかに今日の分が残っていれば、期日前の問いは飛ばす（今日の分を解き終えたあとの練習なら、資料の続きを出す）
    const othersForToday = candidates.some(
      (q) => q.groupId !== groupId && timesOf(q) < timesOf(lastQuestion) && forToday(q),
    )
    if (rest[0] && !othersForToday) return rest[0]
  }

  const [first] = shuffle(candidates, random)
    .map((q) => ({ q, times: timesOf(q), rank: rank(q) }))
    .sort((a, b) => a.times - b.times || a.rank - b.rank || order(a.q, a.rank) - order(b.q, b.rank))
  const picked = first?.q ?? null

  // 資料つきの問いが選ばれたら、その資料の最初の問い（まだ出した回数が少ないもの）から始める。
  // 今日の分として選ばれたときは、資料の中の今日の分の問いから
  if (picked?.groupId !== undefined) {
    const group = matched.filter((q) => q.groupId === picked.groupId)
    const fewest = Math.min(...group.map(timesOf))
    const onlyToday = forToday(picked)
    return group.find((q) => timesOf(q) === fewest && q.id !== last && (!onlyToday || forToday(q))) ?? picked
  }
  return picked
}

/** 論点の順に出すとき、範囲の中で次に出る新しい問題の論点（まだ解いていない問題がなければ null）。pool は論点の並び順 */
export function nextNewTopic(matched: readonly Question[], cards: ReadonlyMap<string, CardState>): string | null {
  return matched.find((q) => !cards.has(q.id))?.topic ?? null
}

/** 出題の中でまちがえた問題（「わからない」を含む）のID。同じ問題は1回だけ、最初に出た順 */
export function missedIds(session: Pick<SessionState, 'questionIds' | 'results'>): string[] {
  const ids = new Set<string>()
  session.results.forEach((result, i) => {
    const id = session.questionIds[i]
    if (id !== undefined && result !== 'correct') ids.add(id)
  })
  return [...ids]
}

/**
 * 「まちがえた問題だけ解き直す」：前の出題でまちがえた問題を、出た順のまま出す（問数を決める出題）。
 * まちがえた問題がなければ null。
 */
export function startRetry(session: Pick<SessionState, 'questionIds' | 'results'>, now: Date): SessionState | null {
  const questionIds = missedIds(session)
  if (questionIds.length === 0) return null
  return { mode: 'retry', questionIds, index: 0, results: [], startedAt: now.toISOString() }
}

/** いま何周目か（その位置の問題が、この出題の中で何回目の出題か） */
export function lapNumber(questionIds: readonly string[], index: number): number {
  const id = questionIds[index]
  if (id === undefined) return 1
  let lap = 0
  for (let i = 0; i <= index; i++) if (questionIds[i] === id) lap++
  return lap
}
