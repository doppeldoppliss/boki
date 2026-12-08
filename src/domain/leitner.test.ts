import { describe, expect, it } from 'vitest'
import { addDays, applyAnswer, daysBetween, isDue, studyDay } from './leitner'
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
  })
  it('問題が修正されていたら、期日前でも習得済みでも出す', () => {
    expect(isDue(card(), '2026-12-09', 2)).toBe(true)
    expect(isDue(card({ mastered: true }), '2026-12-09', 2)).toBe(true)
  })
})
