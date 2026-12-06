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
}

export interface RecordSet {
  attempts: Attempt[]
  cards: CardState[]
  flags: Flag[]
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
  return {
    app: EXPORT_APP,
    formatVersion: EXPORT_FORMAT_VERSION,
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : '',
    attempts: raw.attempts,
    cards: raw.cards,
    flags: raw.flags,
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
 * 端末の記録に、読み込んだ記録を合わせる（どちらの記録も消さない）。
 * - 解答の記録：uid が同じものは1つにまとめる
 * - 復習箱：問題ごとに、最後に解いた日時が新しいほうを採る
 * - 疑義の印：どちらかに付いていれば残す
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

  return {
    attempts: [...attempts.values()].sort((a, b) => a.answeredAt.localeCompare(b.answeredAt)),
    cards: [...cards.values()],
    flags: [...flags.values()],
  }
}
