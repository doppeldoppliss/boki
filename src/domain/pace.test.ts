import { describe, expect, it } from 'vitest'
import { EXAM_DAY, GOAL_DAY, LAP_DAY, dailyPace, paceDeadline } from './pace'
import { makeAttempt, makeCard, makeQuestion } from './testing'

const pool = Array.from({ length: 10 }, (_, i) => makeQuestion(`Q${i}`))

describe('paceDeadline', () => {
  it('一巡の期限は受験日の4週間前', () => {
    expect(EXAM_DAY).toBe('2027-03-14')
    expect(LAP_DAY).toBe('2027-02-14')
  })

  it('2月14日までは2月14日、過ぎたら受験日、それも過ぎたら3月31日、その後は null', () => {
    expect(paceDeadline('2026-12-07')).toBe(LAP_DAY)
    expect(paceDeadline('2027-02-14')).toBe(LAP_DAY)
    expect(paceDeadline('2027-02-15')).toBe(EXAM_DAY)
    expect(paceDeadline('2027-03-15')).toBe(GOAL_DAY)
    expect(paceDeadline('2027-03-31')).toBe(GOAL_DAY)
    expect(paceDeadline('2027-04-01')).toBeNull()
  })
})

describe('dailyPace', () => {
  it('未着手の問題を、期限までの日数（今日と期限の日をふくむ）で割って切り上げる', () => {
    // 2月10日〜14日の5日で10問 → 1日2問
    expect(dailyPace(pool, new Map(), [], '2027-02-10')).toEqual({ newTarget: 2, newDone: 0, unseen: 10, deadline: LAP_DAY })
    // 2月12日〜14日の3日で10問 → 4問（切り上げ）
    expect(dailyPace(pool, new Map(), [], '2027-02-12')?.newTarget).toBe(4)
  })

  it('今日初めて解いた問題は、今日の始まりには未着手だったとして数える（解くたびに目安が減らない）', () => {
    const cards = new Map([makeCard('Q0'), makeCard('Q1'), makeCard('Q2')].map((c) => [c.questionId, c]))
    const attempts = [
      makeAttempt('Q0', 'correct', { day: '2027-02-01' }), // 前の日に初めて解いた
      makeAttempt('Q0', 'correct', { day: '2027-02-10' }), // 今日は復習
      makeAttempt('Q1', 'wrong', { day: '2027-02-10' }),
      makeAttempt('Q1', 'correct', { day: '2027-02-10' }), // 同じ問題を2回解いても1問
      makeAttempt('Q2', 'correct', { day: '2027-02-10' }),
    ]
    // 今日の始まりの未着手は 7＋2＝9 問 → 5日で 2問
    expect(dailyPace(pool, cards, attempts, '2027-02-10')).toEqual({ newTarget: 2, newDone: 2, unseen: 7, deadline: LAP_DAY })
  })

  it('範囲にない問題（検証待ち・出題をやめた問題）の記録は数えない', () => {
    const attempts = [makeAttempt('GONE', 'correct', { day: '2027-02-10' })]
    expect(dailyPace(pool, new Map(), attempts, '2027-02-10')?.newDone).toBe(0)
  })

  it('全問を解き終えていれば目安は 0', () => {
    const cards = new Map(pool.map((q) => [q.id, makeCard(q.id)]))
    const attempts = pool.map((q) => makeAttempt(q.id, 'correct', { day: '2027-01-05' }))
    expect(dailyPace(pool, cards, attempts, '2027-02-10')?.newTarget).toBe(0)
  })

  it('期限の日はその日のうちに残りをすべて', () => {
    expect(dailyPace(pool, new Map(), [], LAP_DAY)?.newTarget).toBe(10)
  })

  it('3月31日を過ぎたら null', () => {
    expect(dailyPace(pool, new Map(), [], '2027-04-01')).toBeNull()
  })
})
