// 問題データ（リポジトリ直下の data/）を読み込む唯一の入口。
// 形の正しさは scripts の validate で保証するので、ここでは型を付けるだけにする。
import type { Account, Question, Topic } from '../domain/types'
import accountsJson from '../../data/accounts.json'
import topicsJson from '../../data/topics.json'

const questionModules = import.meta.glob<Question[]>('../../data/questions/**/*.json', {
  eager: true,
  import: 'default',
})

export const allQuestions: Question[] = Object.values(questionModules).flat()

export const questionById = new Map(allQuestions.map((q) => [q.id, q]))

export const accounts = accountsJson as Account[]

export const topics = topicsJson as Topic[]

export const topicById = new Map(topics.map((t) => [t.id, t]))

export const FIELD_NAMES = { commercial: '商業簿記', industrial: '工業簿記' } as const
