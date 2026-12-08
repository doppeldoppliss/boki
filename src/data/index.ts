// 問題データ（リポジトリ直下の data/）を読み込む唯一の入口。
// 形の正しさは scripts の validate で保証するので、ここでは型を付けるだけにする。
import type { Account, ExamSet, MockExam, Question, Topic } from '../domain/types'
import accountsJson from '../../data/accounts.json'
import topicsJson from '../../data/topics.json'
import sistersJson from '../../data/sisters.json'
import { buildSisterUnits } from '../domain/sisters'

const questionModules = import.meta.glob<Question[]>('../../data/questions/**/*.json', {
  eager: true,
  import: 'default',
})

export const topics = topicsJson as Topic[]

const topicOrder = new Map(topics.map((t, i) => [t.id, i]))

/**
 * 全問題。論点の並び（data/topics.json の順）にそろえる。論点の中は問題データの順のまま。
 * 「新しい問題を論点の順に出す」を選んだときは、この並びで上の論点から出す（domain/session.ts の pickNext）
 */
export const allQuestions: Question[] = Object.values(questionModules)
  .flat()
  .sort((a, b) => (topicOrder.get(a.topic) ?? topics.length) - (topicOrder.get(b.topic) ?? topics.length))

export const questionById = new Map(allQuestions.map((q) => [q.id, q]))

export const accounts = accountsJson as Account[]

export const topicById = new Map(topics.map((t) => [t.id, t]))

export const FIELD_NAMES = { commercial: '商業簿記', industrial: '工業簿記' } as const

// ---- 大問セット・模試（docs/plan.md 6章28）。一問一答の allQuestions には入れない（復習箱・正答率に出さないため） ----

const setModules = import.meta.glob<ExamSet>('../../data/sets/**/*.json', { eager: true, import: 'default' })
const mockModules = import.meta.glob<MockExam>('../../data/mocks/*.json', { eager: true, import: 'default' })

/** すべての大問セット（練習用と模試用） */
export const allSets: ExamSet[] = Object.values(setModules).sort((a, b) => a.id.localeCompare(b.id))

export const setById = new Map(allSets.map((s) => [s.id, s]))

export const allMocks: MockExam[] = Object.values(mockModules).sort((a, b) => a.id.localeCompare(b.id))

export const mockById = new Map(allMocks.map((m) => [m.id, m]))

// ---- 姉妹問題の組（docs/plan.md 6章41）。組は1つの問題として数え、復習箱も組で共有する（domain/sisters.ts） ----

export const sisterUnits = buildSisterUnits(sistersJson as { id: string; questions: string[] }[])
