// 端末内の IndexedDB（Dexie）に学習記録を保存する実装。
import Dexie from 'dexie'
import type { Table } from 'dexie'
import type { CardState } from '../domain/leitner'
import { DEFAULT_SETTINGS } from '../domain/records'
import type { Attempt, Flag, RecordSet, SessionState, StudySettings } from '../domain/records'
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

  constructor() {
    super('boki2-drill')
    this.version(1).stores({
      attempts: 'uid, questionId, day',
      cards: 'questionId',
      flags: 'questionId',
      kv: 'key',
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

    async getSettings() {
      const row = await db.kv.get(SETTINGS_KEY)
      return { ...DEFAULT_SETTINGS, ...(row?.value as Partial<StudySettings> | undefined) }
    },
    async saveSettings(settings) {
      await db.kv.put({ key: SETTINGS_KEY, value: settings })
    },

    async exportRecords(): Promise<RecordSet> {
      const [attempts, cards, flags] = await Promise.all([
        db.attempts.toArray(),
        db.cards.toArray(),
        db.flags.toArray(),
      ])
      return { attempts, cards, flags }
    },
    async replaceRecords(records) {
      await db.transaction('rw', db.attempts, db.cards, db.flags, async () => {
        await Promise.all([db.attempts.clear(), db.cards.clear(), db.flags.clear()])
        await db.attempts.bulkPut(records.attempts)
        await db.cards.bulkPut(records.cards)
        await db.flags.bulkPut(records.flags)
      })
    },
  }
}
