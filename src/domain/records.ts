// 学習記録の形と、書き出し・読み込み（端末間の移行）の純粋ロジック。
import type { ExamPart } from './examPart'
import type { CardState } from './leitner'
import type { QuestionResponse } from './scoring'

/** unknown ＝「わからない」ボタン（復習箱では不正解と同じ扱い） */
export type AttemptResult = 'correct' | 'wrong' | 'unknown'

/** 1回の解答の記録 */
export interface Attempt {
  /** 端末をまたいでも重ならないID（読み込みで記録を合わせるときの目印） */
  uid: string
  questionId: string
  /** 解いた問題の版 */
  rev: number
  /** 解いた日時（ISO形式） */
  answeredAt: string
  /** 学習日（午前4時切り替え） */
  day: string
  result: AttemptResult
  /** 入力した答え（疑義の見直し用） */
  response?: QuestionResponse
}

/**
 * 模試・大問まるごとを1回解いた記録（docs/plan.md 6章28）。一問一答の記録（attempts・cards）とは別に保存する。
 * 途中のあいだは finishedAt がない。
 */
export interface ExamAttempt {
  uid: string
  kind: 'mock' | 'drill'
  /** 模試のID（MOCK-01）か、大問セットのID（S3-001） */
  targetId: string
  /** 解いたときの各大問セットの版（セットID → rev） */
  revs: Record<string, number>
  /** その模試・セットを何回目に解いたか（1＝初見。合否の判断に使うのは1回目だけ） */
  attemptNo: number
  startedAt: string
  /** 最後に保存した日時（読み込みで記録を合わせるとき、新しいほうを採る） */
  updatedAt: string
  /** 画面を開いていた時間の合計（ミリ秒） */
  elapsedMs: number
  /** 途中で止めた回数 */
  pauses: number
  /** 中の問いのID → 入力した答え */
  responses: Record<string, QuestionResponse>
  /** 制限時間になった時点の答え（時間外で続けたとき。点はこの答えで出す） */
  atLimit?: Record<string, QuestionResponse>
  /** 提出した日時 */
  finishedAt?: string
  /** 任意（2026-12 に足した）。大問ごとに、その大問を開いていた時間（セットID → ミリ秒）。時間配分の見直しに使う */
  partMs?: Record<string, number>
  /** 任意（2026-12 に足した）。画面の電卓を開いたか（本番では使えないので、結果で知らせる）。電卓は 2026-12-13 に外したので、それより前の記録だけにある（docs/plan.md 6章77） */
  usedCalculator?: boolean
}

/** 疑義の印 */
export interface Flag {
  questionId: string
  rev: number
  flaggedAt: string
}

/** 出題設定（「範囲を選ぶ」画面） */
export interface SetupOptions {
  /** 選んだ論点の id */
  topics: string[]
  /** 2027年改定で廃止・変更の問題を除く */
  excludeRevised: boolean
  /** 大問でしぼる。ない・空なら、しぼらない（選んだ論点の全問） */
  parts?: ExamPart[]
  /** まだ解いていない問題の出し方。'topic'＝論点の並びの上から。ないときは、範囲の中からばらばらに出す（飽きないように。docs/plan.md 6章36） */
  order?: 'topic'
}

/** 解いている途中の出題（解いている画面を読み込み直しても続きから出せるように保存する。ホームに「続きから」は出さない） */
export interface SessionState {
  /** review＝今日の復習、custom＝範囲を選んだ出題、retry＝前の出題でまちがえた問題の解き直し */
  mode: 'review' | 'custom' | 'retry'
  /** 出題した問題を順に並べたもの。問数を決めない出題では、次の1問を決めるたびに末尾へ足す */
  questionIds: string[]
  /** 次に解く問題の位置。questionIds.length と同じなら解き終わり */
  index: number
  results: AttemptResult[]
  startedAt: string
  /**
   * 問数を決めない出題（「すぐ始める」「範囲を選ぶ」）の出題設定。これがあると、1問解くたびに次の問題を選び足す。
   * ないとき（今日の復習）は、questionIds を解き終えたら終わり。
   */
  setup?: SetupOptions
}

export interface StudySettings {
  /** 開発用：検証待ち（draft）の問題も出題する */
  includeDraft: boolean
  lastSetup?: SetupOptions
}

export const DEFAULT_SETTINGS: StudySettings = { includeDraft: false }

export const EXPORT_APP = 'boki2-drill'
export const EXPORT_FORMAT_VERSION = 1

/** 書き出しファイルの中身 */
export interface ExportData {
  app: typeof EXPORT_APP
  formatVersion: typeof EXPORT_FORMAT_VERSION
  exportedAt: string
  attempts: Attempt[]
  cards: CardState[]
  flags: Flag[]
  /** 任意（模試・大問まるごとの記録。2026-12 に足した。ない古いファイルも読める） */
  examAttempts?: ExamAttempt[]
}

export interface RecordSet {
  attempts: Attempt[]
  cards: CardState[]
  flags: Flag[]
  /** 模試・大問まるごとの記録（ないときは空と同じ） */
  examAttempts?: ExamAttempt[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const isString = (v: unknown): v is string => typeof v === 'string' && v !== ''
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)

function isAttempt(v: unknown): v is Attempt {
  return (
    isRecord(v) &&
    isString(v.uid) &&
    isString(v.questionId) &&
    isInt(v.rev) &&
    isString(v.answeredAt) &&
    isString(v.day) &&
    (v.result === 'correct' || v.result === 'wrong' || v.result === 'unknown')
  )
}

function isCard(v: unknown): v is CardState {
  return (
    isRecord(v) &&
    isString(v.questionId) &&
    isInt(v.rev) &&
    isInt(v.box) &&
    v.box >= 1 &&
    v.box <= 5 &&
    typeof v.dueDay === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(v.dueDay) &&
    typeof v.mastered === 'boolean' &&
    isString(v.lastAnsweredAt)
  )
}

function isFlag(v: unknown): v is Flag {
  return isRecord(v) && isString(v.questionId) && isInt(v.rev) && isString(v.flaggedAt)
}

function isExamAttempt(v: unknown): v is ExamAttempt {
  return (
    isRecord(v) &&
    isString(v.uid) &&
    (v.kind === 'mock' || v.kind === 'drill') &&
    isString(v.targetId) &&
    isRecord(v.revs) &&
    isInt(v.attemptNo) &&
    v.attemptNo >= 1 &&
    isString(v.startedAt) &&
    isString(v.updatedAt) &&
    isInt(v.elapsedMs) &&
    isInt(v.pauses) &&
    isRecord(v.responses) &&
    (v.atLimit === undefined || isRecord(v.atLimit)) &&
    (v.finishedAt === undefined || isString(v.finishedAt)) &&
    (v.partMs === undefined || (isRecord(v.partMs) && Object.values(v.partMs).every(isInt))) &&
    (v.usedCalculator === undefined || typeof v.usedCalculator === 'boolean')
  )
}

/** 読み込んだファイルが、このアプリの書き出しファイルかを確かめる。だめなら理由の文字列を返す */
export function parseExport(raw: unknown): ExportData | string {
  if (!isRecord(raw) || raw.app !== EXPORT_APP) return 'このアプリの記録ファイルではありません。'
  if (raw.formatVersion !== EXPORT_FORMAT_VERSION) {
    return `記録ファイルの形式（バージョン ${String(raw.formatVersion)}）に対応していません。アプリを最新にしてください。`
  }
  if (!Array.isArray(raw.attempts) || !Array.isArray(raw.cards) || !Array.isArray(raw.flags)) {
    return '記録ファイルの中身が壊れています。'
  }
  if (!raw.attempts.every(isAttempt) || !raw.cards.every(isCard) || !raw.flags.every(isFlag)) {
    return '記録ファイルの中身に、読めない記録があります。'
  }
  if (raw.examAttempts !== undefined && (!Array.isArray(raw.examAttempts) || !raw.examAttempts.every(isExamAttempt))) {
    return '記録ファイルの中身に、読めない模試・大問の記録があります。'
  }
  return {
    app: EXPORT_APP,
    formatVersion: EXPORT_FORMAT_VERSION,
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : '',
    attempts: raw.attempts,
    cards: raw.cards,
    flags: raw.flags,
    ...(Array.isArray(raw.examAttempts) ? { examAttempts: raw.examAttempts as ExamAttempt[] } : {}),
  }
}

export function buildExport(records: RecordSet, now: Date): ExportData {
  return {
    app: EXPORT_APP,
    formatVersion: EXPORT_FORMAT_VERSION,
    exportedAt: now.toISOString(),
    ...records,
  }
}

/**
 * 同じ受験（uid）の記録が2つあるとき、e を採るか。提出したものは、途中のものより必ず優先する
 * （もう一方の端末で古い「途中」を開いて保存し直すと、updatedAt だけ新しくなり、提出した結果が消えるため。2026-12-11。docs/plan.md 6章60）
 */
function newerExam(e: ExamAttempt, current: ExamAttempt): boolean {
  const done = e.finishedAt !== undefined
  const currentDone = current.finishedAt !== undefined
  if (done !== currentDone) return done
  if (e.updatedAt !== current.updatedAt) return e.updatedAt > current.updatedAt
  // 答えが同じで時計だけ進んだもの（ExamPlayScreen は答えを変えるまで updatedAt を変えない）は、時計の進んだほうを採る
  return e.elapsedMs > current.elapsedMs
}

/**
 * 端末の記録に、読み込んだ記録を合わせる（どちらの記録も消さない）。
 * - 解答の記録：uid が同じものは1つにまとめる
 * - 復習箱：問題ごとに、最後に解いた日時が新しいほうを採る
 * - 疑義の印：どちらかに付いていれば残す
 * - 模試・大問の記録：uid が同じものは、最後に保存した日時が新しいほうを採る
 */
export function mergeRecords(local: RecordSet, incoming: RecordSet): RecordSet {
  const attempts = new Map<string, Attempt>()
  for (const a of [...local.attempts, ...incoming.attempts]) {
    if (!attempts.has(a.uid)) attempts.set(a.uid, a)
  }

  const cards = new Map<string, CardState>()
  for (const c of [...local.cards, ...incoming.cards]) {
    const current = cards.get(c.questionId)
    if (!current || c.lastAnsweredAt > current.lastAnsweredAt) cards.set(c.questionId, c)
  }

  const flags = new Map<string, Flag>()
  for (const f of [...local.flags, ...incoming.flags]) {
    const current = flags.get(f.questionId)
    if (!current || f.flaggedAt > current.flaggedAt) flags.set(f.questionId, f)
  }

  const exams = new Map<string, ExamAttempt>()
  for (const e of [...(local.examAttempts ?? []), ...(incoming.examAttempts ?? [])]) {
    const current = exams.get(e.uid)
    if (!current || newerExam(e, current)) exams.set(e.uid, e)
  }

  return {
    attempts: [...attempts.values()].sort((a, b) => a.answeredAt.localeCompare(b.answeredAt)),
    cards: [...cards.values()],
    flags: [...flags.values()],
    examAttempts: [...exams.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt)),
  }
}
