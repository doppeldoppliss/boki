// 出題する問題を選ぶ純粋ロジック。乱数は外から渡す（テストで結果を固定できるように）。
import { matchesParts, normalizeParts } from './examPart'
import { isDue, studyDay } from './leitner'
import type { CardState } from './leitner'
import { solvedUnitKeys } from './pace'
import type { Attempt, SessionState, SetupOptions } from './records'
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
 * 「今日の復習」に数える・出す問題：前回「範囲を選ぶ」で選んだ範囲（「すぐ始める」と同じ）。
 * 講義をまだ見ていない論点の復習が混ざらないようにする。範囲の外の復習は消えず、範囲に戻すとまた出る（docs/plan.md 6章91）
 */
export function reviewPool(pool: readonly Question[], last?: SetupOptions): Question[] {
  return matchSetup(pool, initialSetup(pool, last))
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
  return spreadGroups(shuffle(due.slice(0, REVIEW_LIMIT), random))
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
 * 同じ資料（groupId）の問いが隣どうしにならないように並べ直す（できるかぎり。ほかの問題が足りなければ続くこともある）。
 * どの問いも資料だけで解けるので、続けて出すと前の問いの数字がヒントになってしまうため（2026-12-08 本人の希望。docs/plan.md 6章51）。
 * それ以外の並びは list の順を保つ
 */
export function spreadGroups(list: readonly Question[]): Question[] {
  const rest = [...list]
  const result: Question[] = []
  while (rest.length > 0) {
    const prev = result[result.length - 1]?.groupId
    const crowded = crowdedGroup(rest, prev)
    const i =
      crowded !== undefined
        ? rest.findIndex((q) => q.groupId === crowded)
        : rest.findIndex((q) => q.groupId === undefined || q.groupId !== prev)
    result.push(...rest.splice(i < 0 ? 0 : i, 1))
  }
  return result
}

/**
 * 残りの問題の中で、いま出さないとあとで同じ資料の問いが続いてしまう資料（残りのおよそ半分以上をしめる資料）。
 * なければ undefined。prev（直前の問題の資料）は除く
 */
function crowdedGroup(rest: readonly Question[], prev: string | undefined): string | undefined {
  const counts = new Map<string, number>()
  for (const q of rest) if (q.groupId !== undefined) counts.set(q.groupId, (counts.get(q.groupId) ?? 0) + 1)
  for (const [group, count] of counts) if (group !== prev && 2 * count - 1 >= rest.length) return group
  return undefined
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
 * 出題を選ぶのに要るもの一式。画面は startEndless / pickNext を直接呼ばず、これを beginEndless / chooseNext に渡す。
 * 姉妹の組と「一度でも正解した問題」は startEndless / pickNext では省略できる引数なので、書き忘れても型が通り、
 * 「姉妹は組で1問」（docs/plan.md 6章41）と「未正解を先に出す」（6章15②）がだまって外れる。ここでは必ず渡す形にする。
 */
export interface PickSource {
  pool: readonly Question[]
  /** 復習箱（姉妹の組で共有したもの。domain/sisters.ts の shareSisterCards） */
  cards: ReadonlyMap<string, CardState>
  /** これまでの解答（一度でも正解した問題を数えるのに使う） */
  attempts: readonly Attempt[]
  /** 姉妹問題の組（data の sisterUnits） */
  units: SisterUnits
}

/** 画面から、問数を決めない出題を新しく始める（startEndless に、姉妹の組と正解済みの問題を必ず付けて渡す） */
export function beginEndless(source: PickSource, options: SetupOptions, now: Date, random: () => number = Math.random): SessionState | null {
  return startEndless(source.pool, source.cards, options, now, random, source.units, solvedUnitKeys(source.attempts, source.units))
}

/** 画面から、次の1問を選ぶ（pickNext に、姉妹の組と正解済みの問題を必ず付けて渡す） */
export function chooseNext(
  source: PickSource,
  options: SetupOptions,
  today: string,
  asked: readonly string[],
  random: () => number = Math.random,
): Question | null {
  return pickNext(source.pool, source.cards, options, today, asked, random, source.units, solvedUnitKeys(source.attempts, source.units))
}

/**
 * 問数を決めない出題を新しく始める。最初の1問だけ選び、あとは1問解くたびに pickNext で選び足す。
 * 画面からは beginEndless を使う。
 * 設定に合う問題が1問もなければ null。
 */
export function startEndless(
  pool: readonly Question[],
  cards: ReadonlyMap<string, CardState>,
  options: SetupOptions,
  now: Date,
  random: () => number = Math.random,
  units?: SisterUnits,
  /** 一度でも正解した問題（組の鍵。pace.ts の solvedUnitKeys） */
  solved?: ReadonlySet<string>,
): SessionState | null {
  const first = pickNext(pool, cards, options, studyDay(now), [], random, units, solved)
  if (!first) return null
  return { mode: 'custom', questionIds: [first.id], index: 0, results: [], startedAt: now.toISOString(), setup: options }
}

/**
 * 「範囲を選ぶ」「すぐ始める」（問数を決めない出題）：設定に合う問題から、次に出す1問を選ぶ。
 * 過去問道場と同じく、範囲の中からランダムに出す（2026-12-08 本人の希望。docs/plan.md 6章40）。
 * 復習の期日が来た問題を先に出すのは「今日の復習」だけにする（期日を先に出すと、出題の大半が見たことのある問題になるため）。
 * - この出題の中で出した回数が少ない問題を先に出す（範囲を一巡してから2周目に入る）
 * - 回数が同じなら、まだ一度も正解していなかった問題（今日まだ解いていないもの）を先に出す。論点はばらばらのまま
 *   （1日の目安が「一度でも正解した問題」の数なので、正解済みの問題ばかり出て目安が進まないことがないように。2026-12-09 docs/plan.md 6章15）
 * - そのうえで、今日まだ解いていない問題を先に出す（出題を始め直しても、さっき解いた問題がすぐまた出ないように）
 * - options.order が 'topic' のときは、まだ解いていない問題を論点の並び（pool の中で先に出てくる論点）の上から先に出す（基礎から順に進めたいとき）
 * - それ以外は乱数で選ぶ（期日・箱・習得は見ない）
 * - 直前に出した問題は、ほかに問題があるかぎり続けて出さない
 * - 同じ資料（groupId）の問いも、ほかの問題と同じく1問ずつばらばらに出す。直前の問題と同じ資料の問いは、出した回数が同じほかの問題があるかぎり続けて出さない
 *   （どの問いも資料だけで解ける。続けて出すと前の問いの数字がヒントになるため。2026-12-08 本人の希望。docs/plan.md 6章51）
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
  /** 一度でも正解した問題（組の鍵）。ないときは区別しない */
  solved?: ReadonlySet<string>,
): Question | null {
  const matched = matchSetup(pool, options)
  const last = asked[asked.length - 1]
  const key = (id: string): string => unitKey(units, id)
  const lastKey = last === undefined ? undefined : key(last)
  const lastGroup = matched.find((q) => q.id === last)?.groupId
  const others = matched.filter((q) => key(q.id) !== lastKey)
  const candidates = others.length > 0 ? others : matched
  /** 直前の問題と同じ資料の問いなら 1（一巡の中で、ほかの問題を先に出す） */
  const sameGroup = (q: Question): number => (lastGroup !== undefined && q.groupId === lastGroup ? 1 : 0)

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
  /** 0：まだ正解していなくて、今日まだ解いていない問題（解けば今日の目安が進む）。1：それ以外 */
  const fresh = (q: Question): number => (solved === undefined || (!solved.has(key(q.id)) && answeredToday(q) === 0) ? 0 : 1)
  /** 論点の並び（pool の中で最初に出てくる順）。論点の順のときの、まだ解いていない問題だけに使う */
  const topicRank = new Map<string, number>()
  for (const q of pool) if (!topicRank.has(q.topic)) topicRank.set(q.topic, topicRank.size)
  const order = (q: Question): number => {
    if (options.order !== 'topic') return 0
    return cards.has(q.id) ? topicRank.size : (topicRank.get(q.topic) ?? 0)
  }

  // この周でまだ出していない問題の中で、同じ資料の問いが多すぎて、いま出さないとあとで続いてしまう資料
  const fewest = Math.min(...matched.map(timesOf))
  const crowded = crowdedGroup(
    matched.filter((q) => timesOf(q) === fewest),
    lastGroup,
  )
  const urgent = (q: Question): number => (crowded !== undefined && q.groupId === crowded ? 0 : 1)

  const [first] = shuffle(candidates, random)
    .map((q) => ({
      q,
      times: timesOf(q),
      fresh: fresh(q),
      order: order(q),
      urgent: urgent(q),
      group: sameGroup(q),
      today: answeredToday(q),
      lastOfUnit: lastOfUnit(q),
    }))
    .sort(
      (a, b) =>
        a.times - b.times ||
        a.fresh - b.fresh ||
        a.order - b.order ||
        a.urgent - b.urgent ||
        a.group - b.group ||
        a.today - b.today ||
        a.lastOfUnit - b.lastOfUnit,
    )
  return first?.q ?? null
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
