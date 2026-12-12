import { describe, expect, it } from 'vitest'
import { SWEEP_DAYS, SWEEP_STALE_DAYS, addDays, applyAnswer, daysBetween, isDue, studyDay, sweepStaleDay } from './leitner'
import type { CardState } from './leitner'

/** 端末の現地時間で日時を作る */
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min)

const card = (overrides: Partial<CardState> = {}): CardState => ({
  questionId: 'C-X-001',
  rev: 1,
  box: 2,
  dueDay: '2026-12-10',
  mastered: false,
  lastAnsweredAt: at(2026, 12, 7).toISOString(),
  ...overrides,
})

const answer = (prev: CardState | undefined, correct: boolean, now: Date, rev = 1) =>
  applyAnswer(prev, { questionId: 'C-X-001', rev, correct, now })

describe('studyDay', () => {
  it('午前4時に日付が変わる', () => {
    expect(studyDay(at(2026, 12, 3, 3, 59))).toBe('2026-12-02')
    expect(studyDay(at(2026, 12, 3, 4, 0))).toBe('2026-12-03')
    expect(studyDay(at(2026, 12, 3, 23, 59))).toBe('2026-12-03')
  })
  it('月・年をまたぐ', () => {
    expect(studyDay(at(2027, 1, 1, 2))).toBe('2026-12-31')
  })
})

describe('addDays / daysBetween', () => {
  it('月末・年末・うるう年をまたぐ', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01')
  })
  it('日数の差', () => {
    expect(daysBetween('2026-12-03', '2027-02-28')).toBe(87)
    expect(daysBetween('2026-12-03', '2026-12-03')).toBe(0)
    expect(daysBetween('2026-12-03', '2026-12-01')).toBe(-2)
  })
})

describe('applyAnswer：初めて解く問題', () => {
  it('正解なら箱3（7日後）', () => {
    expect(answer(undefined, true, at(2026, 12, 3))).toMatchObject({
      box: 3,
      dueDay: '2026-12-10',
      mastered: false,
      rev: 1,
    })
  })
  it('不正解・わからないなら箱1（翌日）', () => {
    expect(answer(undefined, false, at(2026, 12, 3))).toMatchObject({ box: 1, dueDay: '2026-12-04' })
  })
  it('深夜2時に解いたら、前の日として数える', () => {
    expect(answer(undefined, false, at(2026, 12, 4, 2))).toMatchObject({ dueDay: '2026-12-04' })
  })
})

describe('applyAnswer：復習', () => {
  it('期日以降に正解すると次の箱へ進み、間隔が延びる', () => {
    const now = at(2026, 12, 10)
    expect(answer(card({ box: 1 }), true, now)).toMatchObject({ box: 2, dueDay: '2026-12-13' })
    expect(answer(card({ box: 2 }), true, now)).toMatchObject({ box: 3, dueDay: '2026-12-17' })
    expect(answer(card({ box: 3 }), true, now)).toMatchObject({ box: 4, dueDay: '2026-12-24' })
    expect(answer(card({ box: 4 }), true, now)).toMatchObject({ box: 5, dueDay: '2027-01-09' })
  })

  it('期日を過ぎてから正解しても、解いた日から数える', () => {
    expect(answer(card({ box: 2 }), true, at(2026, 12, 20))).toMatchObject({ box: 3, dueDay: '2026-12-27' })
  })

  it('箱5で正解すると習得', () => {
    expect(answer(card({ box: 5 }), true, at(2026, 12, 10))).toMatchObject({ box: 5, mastered: true })
  })

  it('期日より前に正解しても箱は進まない（期日もそのまま）', () => {
    expect(answer(card({ box: 2 }), true, at(2026, 12, 9))).toMatchObject({
      box: 2,
      dueDay: '2026-12-10',
      mastered: false,
    })
    expect(answer(card({ box: 5 }), true, at(2026, 12, 9))).toMatchObject({ box: 5, mastered: false })
  })

  it('不正解なら、期日前でも箱がいくつでも箱1に戻る', () => {
    expect(answer(card({ box: 4 }), false, at(2026, 12, 9))).toMatchObject({ box: 1, dueDay: '2026-12-10' })
    expect(answer(card({ box: 5 }), false, at(2026, 12, 20))).toMatchObject({ box: 1, dueDay: '2026-12-21' })
  })

  it('習得した問題を正解しても習得のまま、間違えたら箱1に戻る', () => {
    const mastered = card({ box: 5, mastered: true })
    expect(answer(mastered, true, at(2027, 1, 20))).toMatchObject({ box: 5, mastered: true })
    expect(answer(mastered, false, at(2027, 1, 20))).toMatchObject({ box: 1, mastered: false })
  })

  it('問題が修正されていたら、初めて解く問題と同じ扱い', () => {
    expect(answer(card({ box: 4 }), true, at(2026, 12, 10), 2)).toMatchObject({
      box: 3,
      dueDay: '2026-12-17',
      rev: 2,
    })
    expect(answer(card({ box: 5, mastered: true }), true, at(2026, 12, 10), 2)).toMatchObject({
      box: 3,
      mastered: false,
    })
  })

  it('解いた日時を記録する', () => {
    const now = at(2026, 12, 10, 21, 30)
    expect(answer(card(), true, now).lastAnsweredAt).toBe(now.toISOString())
  })
})

describe('isDue', () => {
  it('期日が来たら出す。期日前は出さない', () => {
    expect(isDue(card(), '2026-12-09', 1)).toBe(false)
    expect(isDue(card(), '2026-12-10', 1)).toBe(true)
    expect(isDue(card(), '2026-12-25', 1)).toBe(true)
  })
  it('習得した問題は出さない', () => {
    expect(isDue(card({ mastered: true }), '2027-06-01', 1)).toBe(false)
    expect(isDue(card({ mastered: true }), '2027-02-26', 1)).toBe(false)
  })
  it('問題が修正されていたら、期日前でも習得済みでも出す', () => {
    expect(isDue(card(), '2026-12-09', 2)).toBe(true)
    expect(isDue(card({ mastered: true }), '2026-12-09', 2)).toBe(true)
  })
})

describe('直前の総ざらい（docs/plan.md 6章64）', () => {
  // 受験日は 2027-03-13（仮）。総ざらいは 2月27日から
  const mastered = (y: number, m: number, d: number) => card({ box: 5, mastered: true, dueDay: '2027-01-01', lastAnsweredAt: at(y, m, d).toISOString() })

  it('受験日の14日前から。古い順に少しずつ広げて、前日には「受験日の28日前までに解いたきり」まで', () => {
    expect([SWEEP_DAYS, SWEEP_STALE_DAYS]).toEqual([14, 28])
    expect(sweepStaleDay('2027-02-26')).toBeNull()
    expect(sweepStaleDay('2027-02-27')).toBe('2027-01-25')
    expect(sweepStaleDay('2027-02-28')).toBe('2027-01-26')
    expect(sweepStaleDay('2027-03-01')).toBe('2027-01-28')
    expect(sweepStaleDay('2027-03-12')).toBe('2027-02-13')
    // 日が進むと、出す範囲は広がるだけ（一度出た問題が、解かないうちに引っこまない）
    let prev = ''
    for (let day = '2027-02-27'; day <= '2027-03-31'; day = addDays(day, 1)) {
      const stale = sweepStaleDay(day) as string
      expect(stale >= prev).toBe(true)
      prev = stale
    }
  })

  it('受験日とそのあと（受け直しまで）は、今日から28日以上解いていない問題。3月31日を過ぎたら出さない', () => {
    expect(sweepStaleDay('2027-03-13')).toBe('2027-02-13')
    expect(sweepStaleDay('2027-03-20')).toBe('2027-02-20')
    expect(sweepStaleDay('2027-03-31')).toBe('2027-03-03')
    expect(sweepStaleDay('2027-04-01')).toBeNull()
  })

  it('受験日を書きかえると、一緒に動く', () => {
    expect(sweepStaleDay('2027-02-21', '2027-03-08')).toBeNull()
    expect(sweepStaleDay('2027-02-22', '2027-03-08')).toBe('2027-01-20')
    expect(sweepStaleDay('2027-03-07', '2027-03-08')).toBe('2027-02-08')
  })

  it('習得済みで、しばらく解いていない問題を復習に出す（最近解いた習得済みは出さない）', () => {
    // 1月20日に解いたきり：初日から出る
    expect(isDue(mastered(2027, 1, 20), '2027-02-26', 1)).toBe(false)
    expect(isDue(mastered(2027, 1, 20), '2027-02-27', 1)).toBe(true)
    // 2月10日に解いたきり：3月10日から出る
    expect(isDue(mastered(2027, 2, 10), '2027-03-09', 1)).toBe(false)
    expect(isDue(mastered(2027, 2, 10), '2027-03-10', 1)).toBe(true)
    // 2月20日に解いた：受験日までは出ない。受け直しの期間には出る
    expect(isDue(mastered(2027, 2, 20), '2027-03-13', 1)).toBe(false)
    expect(isDue(mastered(2027, 2, 20), '2027-03-20', 1)).toBe(true)
  })

  it('総ざらいで正解したら習得のまま、もう出ない。まちがえたら箱1に戻り、翌日の復習に出る', () => {
    const stale = mastered(2027, 1, 20)
    const ok = applyAnswer(stale, { questionId: 'C-X-001', rev: 1, correct: true, now: at(2027, 2, 27) })
    expect(ok).toMatchObject({ box: 5, mastered: true })
    expect(isDue(ok, '2027-02-27', 1)).toBe(false)
    expect(isDue(ok, '2027-03-12', 1)).toBe(false)
    const ng = applyAnswer(stale, { questionId: 'C-X-001', rev: 1, correct: false, now: at(2027, 2, 27) })
    expect(ng).toMatchObject({ box: 1, mastered: false, dueDay: '2027-02-28' })
    expect(isDue(ng, '2027-02-27', 1)).toBe(false)
    expect(isDue(ng, '2027-02-28', 1)).toBe(true)
  })

  it('習得していない問題は、これまでどおり期日だけで決まる', () => {
    const waiting = card({ box: 5, dueDay: '2027-03-20', lastAnsweredAt: at(2027, 1, 20).toISOString() })
    expect(isDue(waiting, '2027-03-12', 1)).toBe(false)
  })
})
