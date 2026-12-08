// 出題する問題を選ぶ純粋ロジック。乱数は外から渡す（テストで結果を固定できるように）。
import { matchesParts, normalizeParts } from './examPart'
import { isDue, studyDay } from './leitner'
import type { CardState } from './leitner'
import type { SessionState, SetupOptions } from './records'
import { unitKey } from './sisters'
import type { SisterUnits } from './sisters'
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
  /** 姉妹問題の組。組からは1問だけ出す（cards は組で共有したもの。domain/sisters.ts） */
  units?: SisterUnits,
): Question[] {
  const due = oneOfEachUnit(shuffle(dueQuestions(pool, cards, today), random), cards, units).sort((a, b) => {
    const ca = cards.get(a.id)
    const cb = cards.get(b.id)
    return (ca?.box ?? 1) - (cb?.box ?? 1) || (ca?.dueDay ?? '').localeCompare(cb?.dueDay ?? '')
  })
  return keepGroupsTogether(shuffle(due.slice(0, REVIEW_LIMIT), random), pool)
}

/**
 * 姉妹問題の組から1問だけを残す。前回解いた問題（共有した記録の questionId）とは別の問題を先に選ぶ。
 * list の順（呼ぶ側で混ぜておく）は保つ
 */
function oneOfEachUnit(list: readonly Question[], cards: ReadonlyMap<string, CardState>, units: SisterUnits | undefined): Question[] {
  if (!units) return [...list]
  const chosen = new Map<string, Question>()
  for (const q of list) {
    const key = unitKey(units, q.id)
    const known = chosen.get(key)
    if (!known || (cards.get(known.id)?.questionId === known.id && cards.get(q.id)?.questionId !== q.id)) chosen.set(key, q)
  }
  const keep = new Set(chosen.values())
  return list.filter((q) => keep.has(q))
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
  units?: SisterUnits,
): SessionState | null {
  const first = pickNext(pool, cards, options, studyDay(now), [], random, units)
  if (!first) return null
  return { mode: 'custom', questionIds: [first.id], index: 0, results: [], startedAt: now.toISOString(), setup: options }
}

/**
 * 「範囲を選ぶ」「すぐ始める」（問数を決めない出題）：設定に合う問題から、次に出す1問を選ぶ。
 * 過去問道場と同じく、範囲の中からランダムに出す（2026-12-08 本人の希望。docs/plan.md 6章40）。
 * 復習の期日が来た問題を先に出すのは「今日の復習」だけにする（期日を先に出すと、出題の大半が見たことのある問題になるため）。
 * - この出題の中で出した回数が少ない問題を先に出す（範囲を一巡してから2周目に入る）
 * - 回数が同じなら、今日まだ解いていない問題を先に出す（出題を始め直しても、さっき解いた問題がすぐまた出ないように）
 * - options.order が 'topic' のときは、まだ解いていない問題を論点の並び（pool の中で先に出てくる論点）の上から先に出す（基礎から順に進めたいとき）
 * - それ以外は乱数で選ぶ（期日・箱・習得は見ない）
 * - 直前に出した問題は、ほかに問題があるかぎり続けて出さない
 * - 同じ資料（groupId）の問いは、問題データの順に続けて出す。資料の問いをすべて出し終えるまで、ほかの問題をはさまない
 * - 姉妹問題の組（units）は1問として扱う：出した回数・直前の問題・今日解いたかは組で数え、組の中では前回と別の問題を先に出す
 *   （cards は組で共有したもの。domain/sisters.ts の shareSisterCards）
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
  units?: SisterUnits,
): Question | null {
  const matched = matchSetup(pool, options)
  const last = asked[asked.length - 1]
  const key = (id: string): string => unitKey(units, id)
  const lastKey = last === undefined ? undefined : key(last)
  const others = matched.filter((q) => key(q.id) !== lastKey)
  const candidates = others.length > 0 ? others : matched

  const times = new Map<string, number>()
  for (const id of asked) times.set(key(id), (times.get(key(id)) ?? 0) + 1)
  const timesOf = (q: Question): number => times.get(key(q.id)) ?? 0
  /** 組の中で、前回解いた問題なら 1（別の問題を先に出す） */
  const lastOfUnit = (q: Question): number => (units?.has(q.id) && cards.get(q.id)?.questionId === q.id ? 1 : 0)

  /** 今日すでに解いた問題か（ほかの出題で解いた分も含む） */
  const answeredToday = (q: Question): number => {
    const card = cards.get(q.id)
    return card !== undefined && studyDay(new Date(card.lastAnsweredAt)) === today ? 1 : 0
  }
  /** 論点の並び（pool の中で最初に出てくる順）。論点の順のときの、まだ解いていない問題だけに使う */
  const topicRank = new Map<string, number>()
  for (const q of pool) if (!topicRank.has(q.topic)) topicRank.set(q.topic, topicRank.size)
  const order = (q: Question): number => {
    if (options.order !== 'topic') return 0
    return cards.has(q.id) ? topicRank.size : (topicRank.get(q.topic) ?? 0)
  }

  // 直前の問題と同じ資料の問いが残っていれば、その続きを出す
  const lastQuestion = matched.find((q) => q.id === last)
  if (lastQuestion?.groupId !== undefined) {
    const groupId = lastQuestion.groupId
    const rest = matched.find((q) => q.groupId === groupId && q.id !== last && timesOf(q) < timesOf(lastQuestion))
    if (rest) return rest
  }

  const [first] = shuffle(candidates, random)
    .map((q) => ({ q, times: timesOf(q), order: order(q), today: answeredToday(q), lastOfUnit: lastOfUnit(q) }))
    .sort((a, b) => a.times - b.times || a.order - b.order || a.today - b.today || a.lastOfUnit - b.lastOfUnit)
  const picked = first?.q ?? null

  // 資料つきの問いが選ばれたら、その資料の最初の問い（まだ出した回数が少ないもの）から始める
  if (picked?.groupId !== undefined) {
    const group = matched.filter((q) => q.groupId === picked.groupId)
    const fewest = Math.min(...group.map(timesOf))
    return group.find((q) => timesOf(q) === fewest && q.id !== last) ?? picked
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

/** いま何周目か（その位置の問題が、この出題の中で何回目の出題か。姉妹問題の組は1問と数える） */
export function lapNumber(questionIds: readonly string[], index: number, units?: SisterUnits): number {
  const id = questionIds[index]
  if (id === undefined) return 1
  const key = unitKey(units, id)
  let lap = 0
  for (let i = 0; i <= index; i++) if (unitKey(units, questionIds[i] ?? '') === key) lap++
  return lap
}
