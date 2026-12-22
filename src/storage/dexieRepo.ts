// 端末内の IndexedDB（Dexie）に学習記録を保存する実装。
import Dexie from 'dexie'
import type { Table } from 'dexie'
import type { CardState } from '../domain/leitner'
import { DEFAULT_SETTINGS } from '../domain/records'
import type { Attempt, ExamAttempt, Flag, RecordSet, SessionState, StudySettings } from '../domain/records'
import type { StudyRepo } from './repo'

interface KeyValue {
  key: string
  value: unknown
}

class BokiDatabase extends Dexie {
  attempts!: Table<Attempt, string>
  cards!: Table<CardState, string>
  flags!: Table<Flag, string>
  kv!: Table<KeyValue, string>
  examAttempts!: Table<ExamAttempt, string>

  constructor() {
    super('boki2-drill')
    this.version(1).stores({
      attempts: 'uid, questionId, day',
      cards: 'questionId',
      flags: 'questionId',
      kv: 'key',
    })
    // 版2（2026-12）：模試・大問まるごとの記録を足した（docs/plan.md 6章28）
    this.version(2).stores({
      attempts: 'uid, questionId, day',
      cards: 'questionId',
      flags: 'questionId',
      kv: 'key',
      examAttempts: 'uid, targetId',
    })
  }
}

const SESSION_KEY = 'session'
const SETTINGS_KEY = 'settings'

export function createDexieRepo(): StudyRepo {
  const db = new BokiDatabase()
  let askedPersist = false

  /** ブラウザに「この記録を勝手に消さないで」と頼む（頼めない環境では何もしない） */
  const requestPersist = () => {
    if (askedPersist) return
    askedPersist = true
    void navigator.storage?.persist?.().catch(() => undefined)
  }

  return {
    async recordAnswer(attempt, card) {
      requestPersist()
      await db.transaction('rw', db.attempts, db.cards, async () => {
        await db.attempts.put(attempt)
        await db.cards.put(card)
      })
    },
    getCard: (questionId) => db.cards.get(questionId),
    getCards: () => db.cards.toArray(),
    getAttempts: () => db.attempts.toArray(),

    getFlags: () => db.flags.toArray(),
    async setFlag(flag) {
      await db.flags.put(flag)
    },
    async removeFlag(questionId) {
      await db.flags.delete(questionId)
    },

    async getSession() {
      const row = await db.kv.get(SESSION_KEY)
      return (row?.value as SessionState | undefined) ?? null
    },
    async saveSession(session) {
      await db.kv.put({ key: SESSION_KEY, value: session })
    },
    async clearSession() {
      await db.kv.delete(SESSION_KEY)
    },

    getExamAttempts: () => db.examAttempts.toArray(),
    async saveExamAttempt(attempt) {
      requestPersist()
      await db.transaction('rw', db.examAttempts, async () => {
        // 提出した記録を、途中の記録で上書きしない（もう一方の端末で提出したものが、解いている最中に同期で入ったとき。docs/plan.md 6章90）
        if (attempt.finishedAt === undefined && (await db.examAttempts.get(attempt.uid))?.finishedAt !== undefined) return
        await db.examAttempts.put(attempt)
      })
    },
    async removeExamAttempt(uid) {
      await db.transaction('rw', db.examAttempts, async () => {
        // 消すのは途中の記録だけ。提出した記録は残す（6章90）
        if ((await db.examAttempts.get(uid))?.finishedAt === undefined) await db.examAttempts.delete(uid)
      })
    },

    async getSettings() {
      const row = await db.kv.get(SETTINGS_KEY)
      return { ...DEFAULT_SETTINGS, ...(row?.value as Partial<StudySettings> | undefined) }
    },
    async saveSettings(settings) {
      await db.kv.put({ key: SETTINGS_KEY, value: settings })
    },

    async exportRecords(): Promise<RecordSet> {
      const [attempts, cards, flags, examAttempts] = await Promise.all([
        db.attempts.toArray(),
        db.cards.toArray(),
        db.flags.toArray(),
        db.examAttempts.toArray(),
      ])
      return { attempts, cards, flags, examAttempts }
    },
    atomically: (fn) => db.transaction('rw', [db.attempts, db.cards, db.flags, db.examAttempts], fn),
    async replaceRecords(records) {
      await db.transaction('rw', [db.attempts, db.cards, db.flags, db.examAttempts], async () => {
        await Promise.all([db.attempts.clear(), db.cards.clear(), db.flags.clear(), db.examAttempts.clear()])
        await db.attempts.bulkPut(records.attempts)
        await db.cards.bulkPut(records.cards)
        await db.flags.bulkPut(records.flags)
        await db.examAttempts.bulkPut(records.examAttempts ?? [])
      })
    },
  }
}
