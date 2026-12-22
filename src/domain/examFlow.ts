// 模試・大問まるごとの一覧と受験の流れ（docs/plan.md 6章28）。画面から独立した純粋関数。
import { GOAL_DAY } from './examDay'
import { isMockSetId } from './examScore'
import { addDays, studyDay } from './leitner'
import type { ExamAttempt } from './records'
import { shuffle } from './session'
import type { ExamSet, MockExam, SetPart } from './types'

/** アプリに出してよいセットか（verified。開発用の設定がオンなら draft も） */
function showable(set: ExamSet | undefined, includeDraft: boolean): set is ExamSet {
  return set !== undefined && (set.status === 'verified' || (includeDraft && set.status === 'draft'))
}

/** 受けられる模試（中の大問セットがすべてそろって出してよいもの） */
export function availableMocks(
  mocks: readonly MockExam[],
  setById: ReadonlyMap<string, ExamSet>,
  includeDraft: boolean,
): MockExam[] {
  return mocks.filter((m) => m.sets.every((id) => showable(setById.get(id), includeDraft)))
}

/** 提出まで終えた記録 */
export function finishedAttempts(attempts: readonly ExamAttempt[]): ExamAttempt[] {
  return attempts.filter((a) => a.finishedAt !== undefined)
}

/** 解いている途中の記録（あれば最新の1つ） */
export function unfinishedAttempt(
  attempts: readonly ExamAttempt[],
  kind: ExamAttempt['kind'],
  targetId: string,
): ExamAttempt | null {
  const list = attempts
    .filter((a) => a.kind === kind && a.targetId === targetId && a.finishedAt === undefined)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return list[0] ?? null
}

/** 次に解くのが何回目か（提出した回数＋1） */
export function nextAttemptNo(attempts: readonly ExamAttempt[], kind: ExamAttempt['kind'], targetId: string): number {
  return finishedAttempts(attempts).filter((a) => a.kind === kind && a.targetId === targetId).length + 1
}

/** 一度受けた模試に入っている大問セットのID（初見でなくなったので、大問まるごとの一覧に回す） */
export function takenMockSetIds(
  attempts: readonly ExamAttempt[],
  mockById: ReadonlyMap<string, MockExam>,
): Set<string> {
  const ids = new Set<string>()
  for (const a of finishedAttempts(attempts)) {
    if (a.kind !== 'mock') continue
    for (const id of mockById.get(a.targetId)?.sets ?? []) ids.add(id)
  }
  return ids
}

/**
 * 大問まるごとの一覧に出すセット（大問の順、ID順）。
 * 練習用のセットと、受けたあとの模試の大問。模試の大問は、受けるまでは出さない（初見を守る）。
 */
export function drillSets(
  sets: readonly ExamSet[],
  taken: ReadonlySet<string>,
  includeDraft: boolean,
): ExamSet[] {
  const order: SetPart[] = ['1', '2', '3', '4-1', '4-2', '5']
  return sets
    .filter((s) => showable(s, includeDraft) && (!isMockSetId(s.id) || taken.has(s.id)))
    .sort((a, b) => order.indexOf(a.part) - order.indexOf(b.part) || a.id.localeCompare(b.id))
}

/**
 * 大問まるごとの一覧を、選んだ大問（'all' はすべて）にしぼる。解いている途中のセットを先に出し、あとは元の順のまま
 * （34セットが1列に並ぶと長いため。docs/plan.md 6章47）
 */
export function drillsOfPart(sets: readonly ExamSet[], part: SetPart | 'all', attempts: readonly ExamAttempt[]): ExamSet[] {
  const shown = part === 'all' ? [...sets] : sets.filter((s) => s.part === part)
  const open = (s: ExamSet) => (unfinishedAttempt(attempts, 'drill', s.id) ? 0 : 1)
  // sort は安定なので、途中のもの同士・それ以外同士は元の順に並ぶ
  return shown.sort((a, b) => open(a) - open(b))
}

/** その模試・セットの最後に提出した記録 */
export function lastFinished(
  attempts: readonly ExamAttempt[],
  kind: ExamAttempt['kind'],
  targetId: string,
): ExamAttempt | null {
  const list = finishedAttempts(attempts)
    .filter((a) => a.kind === kind && a.targetId === targetId)
    .sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))
  return list[0] ?? null
}

/** 文字列から決まる乱数（同じ受験の中では、選択肢の並びを毎回同じにするため） */
export function seededRandom(seed: string): () => number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  let state = h >>> 0
  return () => {
    // mulberry32
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 選択肢の並び（受験ごと・問いごとに決まる） */
export function choiceOrder(choices: readonly string[], attemptUid: string, questionId: string): string[] {
  return shuffle(choices, seededRandom(`${attemptUid}:${questionId}`))
}

/**
 * 大問まるごとを1週間に解く目安（docs/plan.md 1章「学習のマイルストーン」）。from はその本数にする最初の週の月曜日。新しいものから並べる。
 * 1月は休日を工業簿記の座学にあてるので週1本、2月から週3本（2026-12-22。6章91。それまでは12月14日の週から週3本）
 */
export const DRILL_WEEKLY_TARGETS: readonly { from: string; target: number }[] = [
  { from: '2027-02-01', target: 3 },
  { from: '2027-01-04', target: 1 },
]

/** その週（月曜日）の目安の本数。目安を出す前の週と、3月31日を過ぎた週は null */
function drillTarget(weekStart: string): number | null {
  if (weekStart > GOAL_DAY) return null
  return DRILL_WEEKLY_TARGETS.find((t) => weekStart >= t.from)?.target ?? null
}

export interface WeeklyDrills {
  /** 今週の月曜日（学習日） */
  weekStart: string
  /** 今週、最後まで解いて提出した大問まるごとの本数（同じセットの2回目も1本） */
  drills: number
  /** 今週、提出した模試の回数 */
  mocks: number
  /** 今週の目安（本）。目安を出す前の週と、3月31日を過ぎた週は null */
  target: number | null
}

/**
 * 今週（月曜始まり。学習カレンダーと同じ）に提出した大問まるごと・模試を数える（docs/plan.md 6章71）。
 * 提出した日は、一問一答と同じ学習日（午前4時に日付が変わる）で数える。途中のものは数えない
 */
export function weeklyDrills(attempts: readonly ExamAttempt[], today: string): WeeklyDrills {
  // 0＝日曜 … 6＝土曜。月曜始まりにずらす
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7
  const weekStart = addDays(today, -weekday)
  const thisWeek = finishedAttempts(attempts).filter((a) => {
    const day = studyDay(new Date(a.finishedAt as string))
    return day >= weekStart && day <= today
  })
  return {
    weekStart,
    drills: thisWeek.filter((a) => a.kind === 'drill').length,
    mocks: thisWeek.filter((a) => a.kind === 'mock').length,
    target: drillTarget(weekStart),
  }
}
