import { describe, expect, it } from 'vitest'
import { EXAM_DAY, GOAL_DAY, LAP_DAY, dailyPace, dayMilestone, paceDeadline, progressAfter } from './pace'
import { makeAttempt, makeCard, makeQuestion } from './testing'

const pool = Array.from({ length: 10 }, (_, i) => makeQuestion(`Q${i}`))

describe('paceDeadline', () => {
  it('一巡の期限は1月31日（2月を大問まるごと・模試にあてる）', () => {
    expect(EXAM_DAY).toBe('2027-03-14')
    expect(LAP_DAY).toBe('2027-01-31')
  })

  it('1月31日までは1月31日、過ぎたら受験日、それも過ぎたら3月31日、その後は null', () => {
    expect(paceDeadline('2026-12-07')).toBe(LAP_DAY)
    expect(paceDeadline('2027-01-31')).toBe(LAP_DAY)
    expect(paceDeadline('2027-02-01')).toBe(EXAM_DAY)
    expect(paceDeadline('2027-03-15')).toBe(GOAL_DAY)
    expect(paceDeadline('2027-03-31')).toBe(GOAL_DAY)
    expect(paceDeadline('2027-04-01')).toBeNull()
  })
})

describe('dailyPace', () => {
  it('未着手の問題を、期限までの日数（今日と期限の日をふくむ）で割って切り上げる', () => {
    // 1月27日〜31日の5日で10問 → 1日2問
    expect(dailyPace(pool, new Map(), [], '2027-01-27')).toEqual({ newTarget: 2, newDone: 0, unseen: 10, deadline: LAP_DAY })
    // 1月29日〜31日の3日で10問 → 4問（切り上げ）
    expect(dailyPace(pool, new Map(), [], '2027-01-29')?.newTarget).toBe(4)
  })

  it('今日初めて解いた問題は、今日の始まりには未着手だったとして数える（解くたびに目安が減らない）', () => {
    const cards = new Map([makeCard('Q0'), makeCard('Q1'), makeCard('Q2')].map((c) => [c.questionId, c]))
    const attempts = [
      makeAttempt('Q0', 'correct', { day: '2027-01-20' }), // 前の日に初めて解いた
      makeAttempt('Q0', 'correct', { day: '2027-01-27' }), // 今日は復習
      makeAttempt('Q1', 'wrong', { day: '2027-01-27' }),
      makeAttempt('Q1', 'correct', { day: '2027-01-27' }), // 同じ問題を2回解いても1問
      makeAttempt('Q2', 'correct', { day: '2027-01-27' }),
    ]
    // 今日の始まりの未着手は 7＋2＝9 問 → 5日で 2問
    expect(dailyPace(pool, cards, attempts, '2027-01-27')).toEqual({ newTarget: 2, newDone: 2, unseen: 7, deadline: LAP_DAY })
  })

  it('範囲にない問題（検証待ち・出題をやめた問題）の記録は数えない', () => {
    const attempts = [makeAttempt('GONE', 'correct', { day: '2027-01-27' })]
    expect(dailyPace(pool, new Map(), attempts, '2027-01-27')?.newDone).toBe(0)
  })

  it('全問を解き終えていれば目安は 0', () => {
    const cards = new Map(pool.map((q) => [q.id, makeCard(q.id)]))
    const attempts = pool.map((q) => makeAttempt(q.id, 'correct', { day: '2027-01-05' }))
    expect(dailyPace(pool, cards, attempts, '2027-01-27')?.newTarget).toBe(0)
  })

  it('期限の日はその日のうちに残りをすべて', () => {
    expect(dailyPace(pool, new Map(), [], LAP_DAY)?.newTarget).toBe(10)
  })

  it('3月31日を過ぎたら null', () => {
    expect(dailyPace(pool, new Map(), [], '2027-04-01')).toBeNull()
  })
})

describe('progressAfter・dayMilestone（解く画面の今日の進み具合）', () => {
  const today = '2026-12-10'
  const start = { dueLeft: 1, newDone: 1, newTarget: 2 }

  it('期日の問題を解くと復習の残りが減り（まちがえても）、初めての問題なら新しい問題が増える', () => {
    const due = makeCard('A', { dueDay: today, box: 2 })
    expect(progressAfter(start, due, makeCard('A', { dueDay: '2026-12-11', box: 1 }), today, 1).dueLeft).toBe(0)
    expect(progressAfter(start, undefined, makeCard('B', { dueDay: '2026-12-13', box: 2 }), today, 1).newDone).toBe(2)
    // 期日前の問題を解いても変わらない
    const early = makeCard('C', { dueDay: '2026-12-20', box: 3 })
    expect(progressAfter(start, early, early, today, 1)).toEqual(start)
  })

  it('復習が終わったとき・目安まで全部終わったときを知らせる', () => {
    expect(dayMilestone(start, { ...start, dueLeft: 0 })).toBe('review')
    expect(dayMilestone({ ...start, dueLeft: 0 }, { ...start, dueLeft: 0, newDone: 2 })).toBe('goal')
    expect(dayMilestone({ ...start, newDone: 2 }, { ...start, newDone: 2, dueLeft: 0 })).toBe('goal')
    expect(dayMilestone({ ...start, dueLeft: 0, newDone: 2 }, { ...start, dueLeft: 0, newDone: 3 })).toBeNull()
  })
})
