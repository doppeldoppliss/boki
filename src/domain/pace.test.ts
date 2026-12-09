import { describe, expect, it } from 'vitest'
import { EXAM_DAY, GOAL_DAY, LAP_DAY, dailyPace, dayMilestone, firstCorrectDays, paceDeadline, progressAfter } from './pace'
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

describe('dailyPace（一度でも正解した問題で数える）', () => {
  it('まだ正解していない問題を、期限までの日数（今日と期限の日をふくむ）で割って切り上げる', () => {
    // 1月27日〜31日の5日で10問 → 1日2問
    expect(dailyPace(pool, [], '2027-01-27')).toEqual({ target: 2, done: 0, unsolved: 10, deadline: LAP_DAY })
    // 1月29日〜31日の3日で10問 → 4問（切り上げ）
    expect(dailyPace(pool, [], '2027-01-29')?.target).toBe(4)
  })

  it('まちがえた・わからなかっただけの問題は、まだ正解していない問題に数える', () => {
    const attempts = [makeAttempt('Q0', 'wrong', { day: '2027-01-20' }), makeAttempt('Q1', 'unknown', { day: '2027-01-20' })]
    expect(dailyPace(pool, attempts, '2027-01-27')?.unsolved).toBe(10)
  })

  it('今日はじめて正解した問題は、今日の始まりには未正解だったとして数える（正解するたびに目安が減らない）', () => {
    const attempts = [
      makeAttempt('Q0', 'correct', { day: '2027-01-20' }), // 前の日に正解した
      makeAttempt('Q0', 'correct', { day: '2027-01-27' }), // 今日は復習
      makeAttempt('Q1', 'wrong', { day: '2027-01-27' }),
      makeAttempt('Q1', 'correct', { day: '2027-01-27' }), // 同じ問題を2回解いても1問
      makeAttempt('Q2', 'correct', { day: '2027-01-27' }),
      makeAttempt('Q3', 'wrong', { day: '2027-01-20' }), // 前にまちがえて、今日の復習で正解した
      makeAttempt('Q3', 'correct', { day: '2027-01-27' }),
      makeAttempt('Q4', 'wrong', { day: '2027-01-27' }), // 今日まちがえただけ
    ]
    // 今日の始まりの未正解は 6＋3＝9 問 → 5日で 2問
    expect(dailyPace(pool, attempts, '2027-01-27')).toEqual({ target: 2, done: 3, unsolved: 6, deadline: LAP_DAY })
  })

  it('一度正解した問題をあとでまちがえても、未正解には戻さない', () => {
    const attempts = [makeAttempt('Q0', 'correct', { day: '2027-01-20' }), makeAttempt('Q0', 'wrong', { day: '2027-01-25' })]
    expect(dailyPace(pool, attempts, '2027-01-27')?.unsolved).toBe(9)
    expect(firstCorrectDays(pool, attempts)).toEqual(new Map([['Q0', '2027-01-20']]))
  })

  it('範囲にない問題（検証待ち・出題をやめた問題）の記録は数えない', () => {
    const attempts = [makeAttempt('GONE', 'correct', { day: '2027-01-27' })]
    expect(dailyPace(pool, attempts, '2027-01-27')?.done).toBe(0)
  })

  it('全問を一度は正解していれば目安は 0', () => {
    const attempts = pool.map((q) => makeAttempt(q.id, 'correct', { day: '2027-01-05' }))
    expect(dailyPace(pool, attempts, '2027-01-27')?.target).toBe(0)
  })

  it('期限の日はその日のうちに残りをすべて', () => {
    expect(dailyPace(pool, [], LAP_DAY)?.target).toBe(10)
  })

  it('3月31日を過ぎたら null', () => {
    expect(dailyPace(pool, [], '2027-04-01')).toBeNull()
  })
})

describe('progressAfter・dayMilestone（解く画面の今日の進み具合）', () => {
  const today = '2026-12-10'
  const start = { dueLeft: 1, done: 1, target: 2 }

  it('期日の問題を解くと復習の残りが減り（まちがえても）、はじめて正解したら今日の正解が増える', () => {
    const due = makeCard('A', { dueDay: today, box: 2 })
    expect(progressAfter(start, due, makeCard('A', { dueDay: '2026-12-11', box: 1 }), today, 1, false)).toEqual({ ...start, dueLeft: 0 })
    // 新しい問題を正解した
    expect(progressAfter(start, undefined, makeCard('B', { dueDay: '2026-12-13', box: 2 }), today, 1, true).done).toBe(2)
    // 新しい問題をまちがえた：正解の数は増えない
    expect(progressAfter(start, undefined, makeCard('B', { dueDay: '2026-12-11', box: 1 }), today, 1, false)).toEqual(start)
    // 前にまちがえた問題を、復習で正解した：復習の残りも正解の数も動く
    const wrongBefore = makeCard('D', { dueDay: today, box: 1 })
    expect(progressAfter(start, wrongBefore, makeCard('D', { dueDay: '2026-12-12', box: 2 }), today, 1, true)).toEqual({ dueLeft: 0, done: 2, target: 2 })
    // 期日前の問題を解いても変わらない
    const early = makeCard('C', { dueDay: '2026-12-20', box: 3 })
    expect(progressAfter(start, early, early, today, 1, false)).toEqual(start)
  })

  it('復習が終わったとき・目安まで全部終わったときを知らせる', () => {
    expect(dayMilestone(start, { ...start, dueLeft: 0 })).toBe('review')
    expect(dayMilestone({ ...start, dueLeft: 0 }, { ...start, dueLeft: 0, done: 2 })).toBe('goal')
    expect(dayMilestone({ ...start, done: 2 }, { ...start, done: 2, dueLeft: 0 })).toBe('goal')
    expect(dayMilestone({ ...start, dueLeft: 0, done: 2 }, { ...start, dueLeft: 0, done: 3 })).toBeNull()
  })
})
