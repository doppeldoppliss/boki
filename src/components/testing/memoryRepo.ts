// 端末の記録のまね（画面のテスト用。アプリには入らない）。画面のテストで vi.mock('../storage') に渡す
import { DEFAULT_SETTINGS } from '../../domain/records'
import type { Attempt, ExamAttempt, Flag, SessionState, StudySettings } from '../../domain/records'
import type { CardState } from '../../domain/leitner'
import type { StudyRepo } from '../../storage/repo'

export interface MemoryData {
  attempts: Attempt[]
  cards: CardState[]
  flags: Flag[]
  examAttempts: ExamAttempt[]
  session: SessionState | null
  settings: StudySettings
}

const fresh = (): MemoryData => ({ attempts: [], cards: [], flags: [], examAttempts: [], session: null, settings: { ...DEFAULT_SETTINGS } })

export function createMemoryRepo(): StudyRepo & { data: MemoryData; reset: () => void } {
  const data = fresh()
  const put = <T>(list: T[], item: T, same: (x: T) => boolean) => [...list.filter((x) => !same(x)), item]
  return {
    data,
    reset: () => void Object.assign(data, fresh()),
    async recordAnswer(attempt, card) {
      data.attempts = put(data.attempts, attempt, (a) => a.uid === attempt.uid)
      data.cards = put(data.cards, card, (c) => c.questionId === card.questionId)
    },
    getCard: async (id) => data.cards.find((c) => c.questionId === id),
    getCards: async () => data.cards,
    getAttempts: async () => data.attempts,
    getFlags: async () => data.flags,
    async setFlag(f) {
      data.flags = put(data.flags, f, (x) => x.questionId === f.questionId)
    },
    async removeFlag(id) {
      data.flags = data.flags.filter((f) => f.questionId !== id)
    },
    getSession: async () => data.session,
    async saveSession(s) {
      data.session = s
    },
    async clearSession() {
      data.session = null
    },
    getExamAttempts: async () => data.examAttempts,
    async saveExamAttempt(e) {
      data.examAttempts = put(data.examAttempts, e, (x) => x.uid === e.uid)
    },
    async removeExamAttempt(uid) {
      data.examAttempts = data.examAttempts.filter((e) => e.uid !== uid)
    },
    getSettings: async () => data.settings,
    async saveSettings(s) {
      data.settings = s
    },
    exportRecords: async () => ({ attempts: data.attempts, cards: data.cards, flags: data.flags, examAttempts: data.examAttempts }),
    atomically: (fn) => fn(),
    async replaceRecords(r) {
      Object.assign(data, { attempts: r.attempts, cards: r.cards, flags: r.flags, examAttempts: r.examAttempts ?? [] })
    },
  }
}
