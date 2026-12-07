import { describe, expect, it } from 'vitest'
import { EXAM_PARTS, examPartsOf, matchesParts, normalizeParts, partNames } from './examPart'

describe('examPartsOf（問題がどの大問の練習になるか）', () => {
  it('第4問は、仕訳なら(1)、それ以外なら(2)', () => {
    expect(examPartsOf({ examSection: [4], type: 'journal' })).toEqual(['4-1'])
    expect(examPartsOf({ examSection: [4], type: 'numeric' })).toEqual(['4-2'])
    expect(examPartsOf({ examSection: [4], type: 'choice' })).toEqual(['4-2'])
  })
  it('ほかの大問は、形式に関係なくそのまま', () => {
    expect(examPartsOf({ examSection: [1, 3], type: 'journal' })).toEqual(['1', '3'])
    expect(examPartsOf({ examSection: [2], type: 'numeric' })).toEqual(['2'])
    expect(examPartsOf({ examSection: [4, 5], type: 'numeric' })).toEqual(['4-2', '5'])
  })
})

describe('matchesParts', () => {
  const q = { examSection: [1, 3], type: 'journal' } as const
  it('選んだ大問のどれかに当てはまればよい', () => {
    expect(matchesParts(q, ['3'])).toBe(true)
    expect(matchesParts(q, ['2', '1'])).toBe(true)
    expect(matchesParts(q, ['2', '4-1'])).toBe(false)
  })
  it('大問を選んでいなければ、すべて当てはまる', () => {
    expect(matchesParts(q, [])).toBe(true)
    expect(matchesParts(q, undefined)).toBe(true)
  })
})

describe('normalizeParts / partNames', () => {
  it('知らない値を捨てて、本試験の順に並べる', () => {
    expect(normalizeParts(['5', 'x', '1'])).toEqual(['1', '5'])
    expect(normalizeParts(undefined)).toEqual([])
  })
  it('名前を本試験の順につなぐ', () => {
    expect(partNames(['4-2', '3'])).toBe('第3問・第4問(2)')
    expect(partNames([])).toBe('')
  })
  it('配点の合計は100点', () => {
    expect(EXAM_PARTS.reduce((sum, p) => sum + p.points, 0)).toBe(100)
  })
})

describe('時間配分の目安', () => {
  it('合計が90分を超えず、見直しの時間が残る', () => {
    const total = EXAM_PARTS.reduce((s, p) => s + p.targetMinutes, 0)
    expect(total).toBeLessThanOrEqual(85)
    expect(EXAM_PARTS.every((p) => p.targetMinutes > 0)).toBe(true)
  })
})
