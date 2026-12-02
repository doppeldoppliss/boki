import { describe, expect, it } from 'vitest'
import { accuracyByField, accuracyByTopic, rate, summarizeBoxes, weakTopics } from './stats'
import { makeAttempt, makeCard, makeQuestion } from './testing'

const questions = [
  makeQuestion('F1', { topic: 'fixed-assets' }),
  makeQuestion('F2', { topic: 'fixed-assets' }),
  makeQuestion('S1', { topic: 'securities' }),
  makeQuestion('M1', { topic: 'materials', field: 'industrial' }),
]
const byId = new Map(questions.map((q) => [q.id, q]))

describe('正答率', () => {
  const attempts = [
    makeAttempt('F1', 'correct'),
    makeAttempt('F1', 'wrong'),
    makeAttempt('F2', 'unknown'),
    makeAttempt('S1', 'correct'),
    makeAttempt('M1', 'correct'),
    makeAttempt('GONE', 'correct'), // 問題がなくなった記録
  ]

  it('論点ごとに数える。「わからない」は不正解として数える', () => {
    const result = accuracyByTopic(attempts, byId)
    expect(result.get('fixed-assets')).toEqual({ attempts: 3, correct: 1 })
    expect(result.get('securities')).toEqual({ attempts: 1, correct: 1 })
    expect(result.get('materials')).toEqual({ attempts: 1, correct: 1 })
    expect(result.size).toBe(3)
  })

  it('分野ごとに数える', () => {
    const result = accuracyByField(attempts, byId)
    expect(result.get('commercial')).toEqual({ attempts: 4, correct: 2 })
    expect(result.get('industrial')).toEqual({ attempts: 1, correct: 1 })
  })

  it('rate：解いていなければ null', () => {
    expect(rate({ attempts: 0, correct: 0 })).toBeNull()
    expect(rate({ attempts: 4, correct: 3 })).toBe(0.75)
  })
})

describe('weakTopics', () => {
  it('5回以上解いて正答率70％未満の論点を、正答率の低い順に返す', () => {
    const byTopic = new Map([
      ['a', { attempts: 10, correct: 6 }], // 60％ → 苦手
      ['b', { attempts: 10, correct: 7 }], // 70％ちょうど → 苦手ではない
      ['c', { attempts: 4, correct: 0 }], // 回数が少ない → 判定しない
      ['d', { attempts: 5, correct: 1 }], // 20％ → 苦手
    ])
    expect(weakTopics(byTopic)).toEqual(['d', 'a'])
  })
})

describe('summarizeBoxes', () => {
  it('未着手・箱ごと・習得・今日の復習を数える', () => {
    const cards = new Map(
      [
        makeCard('F1', { box: 1, dueDay: '2026-12-10' }),
        makeCard('F2', { box: 3, dueDay: '2026-12-20' }),
        makeCard('S1', { box: 5, dueDay: '2026-12-01', mastered: true }),
        makeCard('GONE', { box: 1, dueDay: '2026-12-01' }),
      ].map((c) => [c.questionId, c]),
    )
    expect(summarizeBoxes(questions, cards, '2026-12-10')).toEqual({
      unseen: 1,
      boxes: [1, 0, 1, 0, 0],
      mastered: 1,
      due: 1,
    })
  })
})
