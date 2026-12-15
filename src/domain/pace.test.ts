import { describe, expect, it } from 'vitest'
import { CATCH_UP_DAY, EXAM_DAY, GOAL_DAY, LAP_DAY, dailyPace, dayMilestone, firstCorrectDays, firstSolveDay, paceDeadline, paceForecast, progressAfter, progressLine, solvedUnitKeys } from './pace'
import { makeAttempt, makeCard, makeQuestion } from './testing'

const pool = Array.from({ length: 10 }, (_, i) => makeQuestion(`Q${i}`))

describe('paceDeadline', () => {
  it('一巡の期限は1月31日（2月を大問まるごと・模試にあてる）', () => {
    // 1回目は3月8日〜13日に予約する。予約までは幅の最後の日を仮に置く
    expect(EXAM_DAY).toBe('2027-03-13')
    expect(LAP_DAY).toBe('2027-01-31')
  })

  it('1月31日までは1月31日、過ぎたら受験日の3週間前、それを過ぎたら受験日、それも過ぎたら3月31日、その後は null', () => {
    expect(paceDeadline('2026-12-07')).toBe(LAP_DAY)
    expect(paceDeadline('2027-01-31')).toBe(LAP_DAY)
    // 1月31日を過ぎたら、受験日の3週間前までに追いつく（受験日そのものにはしない。docs/plan.md 6章63）
    expect(CATCH_UP_DAY).toBe('2027-02-20')
    expect(paceDeadline('2027-02-01')).toBe(CATCH_UP_DAY)
    expect(paceDeadline('2027-02-20')).toBe(CATCH_UP_DAY)
    expect(paceDeadline('2027-02-21')).toBe(EXAM_DAY)
    expect(paceDeadline('2027-03-13')).toBe(EXAM_DAY)
    expect(paceDeadline('2027-03-14')).toBe(GOAL_DAY)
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
      makeAttempt('Q1', 'correct', { day: '2027-01-27', answeredAt: '2027-01-27T01:00:00.000Z' }),
      makeAttempt('Q1', 'correct', { day: '2027-01-27', answeredAt: '2027-01-27T02:00:00.000Z' }), // 同じ問題を2回正解しても1問
      makeAttempt('Q2', 'correct', { day: '2027-01-27' }),
      makeAttempt('Q3', 'wrong', { day: '2027-01-20' }), // 前にまちがえて、今日の復習で正解した
      makeAttempt('Q3', 'correct', { day: '2027-01-27' }),
      makeAttempt('Q4', 'wrong', { day: '2027-01-27' }), // 今日まちがえただけ
    ]
    // 今日の始まりの未正解は 6＋3＝9 問 → 5日で 2問
    expect(dailyPace(pool, attempts, '2027-01-27')).toEqual({ target: 2, done: 3, unsolved: 6, deadline: LAP_DAY })
    // 今日まちがえたあとに正解した問題は、今日は数えない
    const retried = [makeAttempt('Q5', 'wrong', { day: '2027-01-27', answeredAt: '2027-01-27T01:00:00.000Z' }), makeAttempt('Q5', 'correct', { day: '2027-01-27', answeredAt: '2027-01-27T02:00:00.000Z' })]
    expect(dailyPace(pool, [...attempts, ...retried], '2027-01-27')?.done).toBe(3)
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

  it('1月31日に間に合わなかったら、受験日の3週間前までに追いつく目安になる（受験日までで割ってゆるめない）', () => {
    // 2月16日に10問残っている：2月20日まで5日 → 1日2問（受験日の3月13日までの26日で割ると1問になり、遅れるほどゆるんでいた）
    expect(dailyPace(pool, [], '2027-02-16')).toEqual({ target: 2, done: 0, unsolved: 10, deadline: CATCH_UP_DAY })
  })

  it('期限の日はその日のうちに残りをすべて', () => {
    expect(dailyPace(pool, [], LAP_DAY)?.target).toBe(10)
  })

  it('3月31日を過ぎたら null', () => {
    expect(dailyPace(pool, [], '2027-04-01')).toBeNull()
  })
})

describe('firstSolveDay（はじめて正解したと数える日）', () => {
  const at = (day: string, time: string) => ({ day, answeredAt: `${day}T${time}:00.000Z` })
  it('まちがえた・わからなかった日のうちの正解は数えず、翌日以降の正解で数える', () => {
    expect(firstSolveDay([makeAttempt('A', 'wrong', at('2027-01-20', '01:00')), makeAttempt('A', 'correct', at('2027-01-20', '02:00'))])).toBeNull()
    expect(firstSolveDay([makeAttempt('A', 'unknown', at('2027-01-20', '01:00')), makeAttempt('A', 'correct', at('2027-01-20', '02:00'))])).toBeNull()
    expect(
      firstSolveDay([
        makeAttempt('A', 'wrong', at('2027-01-20', '01:00')),
        makeAttempt('A', 'correct', at('2027-01-20', '02:00')),
        makeAttempt('A', 'correct', at('2027-01-21', '01:00')),
      ]),
    ).toBe('2027-01-21')
  })
  it('その日の最初の正解なら、あとでまちがえても数える。記録の並びが前後していても時刻の順に見る', () => {
    expect(firstSolveDay([makeAttempt('A', 'wrong', at('2027-01-20', '03:00')), makeAttempt('A', 'correct', at('2027-01-20', '02:00'))])).toBe('2027-01-20')
  })
})

describe('solvedUnitKeys', () => {
  it('一度でも正解した問題を、姉妹問題は組の鍵で返す', () => {
    const units = new Map([['A1', 'SIS-001'], ['A2', 'SIS-001']])
    const attempts = [makeAttempt('A2', 'correct', { day: '2027-01-20' }), makeAttempt('B', 'wrong', { day: '2027-01-20' })]
    expect(solvedUnitKeys(attempts, units)).toEqual(new Set(['SIS-001']))
  })
})

describe('progressAfter・dayMilestone（解く画面の今日の進み具合）', () => {
  const today = '2026-12-10'
  const start = { dueLeft: 1, done: 1, target: 2 }

  it('直前の総ざらいで出た習得済みの問題を解くと、復習の残りが減る（docs/plan.md 6章64）', () => {
    const day = '2027-02-27'
    const stale = makeCard('A', { box: 5, mastered: true, dueDay: '2027-01-01', lastAnsweredAt: '2027-01-20T03:00:00.000Z' })
    const solved = makeCard('A', { box: 5, mastered: true, dueDay: '2027-01-01', lastAnsweredAt: '2027-02-27T03:00:00.000Z' })
    expect(progressAfter(start, stale, solved, day, 1, false)).toEqual({ ...start, dueLeft: 0 })
    const missed = makeCard('A', { box: 1, mastered: false, dueDay: '2027-02-28', lastAnsweredAt: '2027-02-27T03:00:00.000Z' })
    expect(progressAfter(start, stale, missed, day, 1, false)).toEqual({ ...start, dueLeft: 0 })
  })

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

describe('progressLine（解く画面の見出しの1行。docs/plan.md 6章81）', () => {
  it('解いている途中は、新しく正解した数と目安、復習の残りを出す。復習が残っていなければ、復習は出さない', () => {
    expect(progressLine({ dueLeft: 5, done: 12, target: 16 })).toEqual({ text: '今日 新しく正解 12／16問・復習 残り5問', done: false })
    expect(progressLine({ dueLeft: 0, done: 12, target: 16 })).toEqual({ text: '今日 新しく正解 12／16問', done: false })
  })

  it('新しく正解した数が目安に届いても、復習が残っていれば済んだことにしない', () => {
    expect(progressLine({ dueLeft: 5, done: 17, target: 16 })).toEqual({ text: '今日 新しく正解 17／16問・復習 残り5問', done: false })
  })

  it('復習も目安も済んだら、済んだと出す。そのあとも数は増える', () => {
    expect(progressLine({ dueLeft: 0, done: 16, target: 16 })).toEqual({ text: '今日の目安は済みました（16／16問）', done: true })
    expect(progressLine({ dueLeft: 0, done: 18, target: 16 }).text).toBe('今日の目安は済みました（18／16問）')
  })

  it('全問を一度は正解したあとは、復習の残りだけを出す', () => {
    expect(progressLine({ dueLeft: 3, done: 0, target: 0 })).toEqual({ text: '今日の復習 残り3問', done: false })
    expect(progressLine({ dueLeft: 0, done: 0, target: 0 })).toEqual({ text: '今日の復習は済みました', done: true })
  })
})

describe('paceForecast（直近のペースで間に合うかの見込み。docs/plan.md 6章71）', () => {
  const big = Array.from({ length: 100 }, (_, i) => makeQuestion(`F${i}`))
  /** day に n 問をはじめて正解した記録（from 番目の問題から） */
  const solveOn = (day: string, from: number, n: number) =>
    Array.from({ length: n }, (_, i) => makeAttempt(`F${from + i}`, 'correct', { day }))

  it('きのうまでの7日にはじめて正解した数を1日あたりにならし、期限の日までの残りを見込む', () => {
    // 1月18日〜24日に14問（1日2問）。1月25日の始まりに残り86問、期限の1月31日まで7日 → 14問進んで72問残る
    const attempts = [...solveOn('2027-01-18', 0, 7), ...solveOn('2027-01-24', 7, 7)]
    expect(paceForecast(big, attempts, '2027-01-25')).toEqual({
      days: 7,
      solved: 14,
      deadline: LAP_DAY,
      left: 72,
      // 86問÷1日2問＝43日 → 1月25日から数えて43日目
      finishDay: '2027-03-08',
    })
  })

  it('間に合うペースなら残りは 0 で、終える日が期限より前になる', () => {
    // 12月1日〜7日に70問（1日10問）。12月8日の始まりに残り30問 → 3日で終わる
    const attempts = Array.from({ length: 7 }, (_, d) => solveOn(`2026-12-0${d + 1}`, d * 10, 10)).flat()
    const f = paceForecast(big, attempts, '2026-12-08')
    expect(f).toMatchObject({ days: 7, solved: 70, left: 0, finishDay: '2026-12-10' })
  })

  it('8日より前の正解と、今日の正解はペースに入れない（今日の正解は、今日の始まりの残りに数える）', () => {
    const attempts = [
      ...solveOn('2026-12-01', 0, 20), // 8日前：ペースには入れないが、残りからは引く
      ...solveOn('2026-12-08', 20, 7), // きのう：7日で7問
      ...solveOn('2026-12-09', 27, 30), // 今日
    ]
    const f = paceForecast(big, attempts, '2026-12-09')
    // 残りは 100−27＝73問。1日1問で、12月9日〜1月31日の54日 → 19問残る
    expect(f).toMatchObject({ days: 7, solved: 7, left: 19 })
    // 今日どれだけ解いても、見込みは変わらない
    expect(paceForecast(big, attempts.slice(0, 27), '2026-12-09')).toEqual(f)
  })

  it('始めて7日たっていなければ、始めた日からきのうまでで見る。今日が初日なら出さない', () => {
    // 12月7日に始めて（まちがいだけ）、12月8日に6問正解。12月9日に見ると2日で6問（1日3問）
    const attempts = [makeAttempt('F99', 'wrong', { day: '2026-12-07' }), ...solveOn('2026-12-08', 0, 6)]
    expect(paceForecast(big, attempts, '2026-12-09')).toMatchObject({ days: 2, solved: 6 })
    expect(paceForecast(big, attempts.slice(0, 1), '2026-12-07')).toBeNull()
    expect(paceForecast(big, [], '2026-12-07')).toBeNull()
  })

  it('7日のあいだに1問も正解していなければ、終える日は出さず、残りは今のまま', () => {
    const attempts = solveOn('2026-12-01', 0, 10)
    expect(paceForecast(big, attempts, '2026-12-20')).toMatchObject({ days: 7, solved: 0, left: 90, finishDay: null })
  })

  it('1月31日を過ぎたら、追いつく期限（受験日の3週間前）で見込む', () => {
    const attempts = [makeAttempt('F99', 'wrong', { day: '2027-01-10' }), ...solveOn('2027-02-01', 0, 7)]
    // 2月2日に見ると、7日で7問（1日1問）。残り93問、2月20日まで19日 → 74問残る
    expect(paceForecast(big, attempts, '2027-02-02')).toMatchObject({ deadline: CATCH_UP_DAY, left: 74 })
  })

  it('全問を一度は正解している・3月31日を過ぎたら null', () => {
    expect(paceForecast(pool, pool.map((q) => makeAttempt(q.id, 'correct', { day: '2026-12-08' })), '2026-12-10')).toBeNull()
    expect(paceForecast(big, solveOn('2027-03-30', 0, 5), '2027-04-01')).toBeNull()
  })
})
