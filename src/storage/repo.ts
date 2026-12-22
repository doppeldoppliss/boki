// 学習記録の保存口。画面はこのインターフェースだけを使う（Dexie を直接触らない）。
// 後でクラウド同期に差し替えるときは、この形を保ったまま実装を入れ替える。
import type { CardState } from '../domain/leitner'
import type { Attempt, ExamAttempt, Flag, RecordSet, SessionState, StudySettings } from '../domain/records'

export interface StudyRepo {
  /** 解答の記録と、その問題の復習箱の状態をまとめて保存する */
  recordAnswer(attempt: Attempt, card: CardState): Promise<void>
  getCard(questionId: string): Promise<CardState | undefined>
  getCards(): Promise<CardState[]>
  getAttempts(): Promise<Attempt[]>

  getFlags(): Promise<Flag[]>
  setFlag(flag: Flag): Promise<void>
  removeFlag(questionId: string): Promise<void>

  /** 解いている途中の出題（なければ null） */
  getSession(): Promise<SessionState | null>
  saveSession(session: SessionState): Promise<void>
  clearSession(): Promise<void>

  /** 模試・大問まるごとの記録（途中のものも含む） */
  getExamAttempts(): Promise<ExamAttempt[]>
  /** 模試・大問まるごとの記録を保存する（途中の保存にも使う） */
  saveExamAttempt(attempt: ExamAttempt): Promise<void>
  /** 途中でやめた模試・大問の記録を消す */
  removeExamAttempt(uid: string): Promise<void>

  getSettings(): Promise<StudySettings>
  saveSettings(settings: StudySettings): Promise<void>

  /** 書き出し用に、記録をすべて取り出す */
  exportRecords(): Promise<RecordSet>
  /** fn の中の読み書き（記録の表だけ）を、ほかのタブの書き込みをはさまずに続けて行う（同期の「読む→合わせる→書き戻す」用） */
  atomically<T>(fn: () => Promise<T>): Promise<T>
  /** 記録をすべて入れ替える（読み込みで、合わせた結果を書き戻すときに使う） */
  replaceRecords(records: RecordSet): Promise<void>
}
