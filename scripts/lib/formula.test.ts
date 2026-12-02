import { describe, expect, it } from 'vitest'
import { evaluateFormula, parseDecimal } from './formula'

function value(source: string): string {
  const result = evaluateFormula(source)
  if (!result.ok) throw new Error(result.error)
  return result.value.d === 1n ? result.value.n.toString() : `${result.value.n}/${result.value.d}`
}

describe('evaluateFormula', () => {
  it('四則演算と優先順位', () => {
    expect(value('1+2*3')).toBe('7')
    expect(value('(1+2)*3')).toBe('9')
    expect(value('10-4-3')).toBe('3')
    expect(value('100/5/2')).toBe('10')
    expect(value(' 300 * 1450 + 450000 - 880000 ')).toBe('5000')
    expect(value('(1500-1450)*(450000/1500)')).toBe('15000')
  })

  it('マイナス記号', () => {
    expect(value('-5+8')).toBe('3')
    expect(value('3*-2')).toBe('-6')
    expect(value('-(2+3)')).toBe('-5')
  })

  it('小数を誤差なく計算する', () => {
    expect(value('0.1*3')).toBe('3/10')
    expect(value('0.1+0.2')).toBe('3/10')
    expect(value('1000000*0.05')).toBe('50000')
    expect(value('600000*0.9/5')).toBe('108000')
  })

  it('途中で割り切れなくても、最後に整数になれば整数', () => {
    expect(value('100/3*3')).toBe('100')
    expect(value('1/3')).toBe('1/3')
  })

  it('式に出てくる数字を返す', () => {
    const result = evaluateFormula('(800000+400000)/(2000-1200)')
    expect(result.ok && result.literals).toEqual(['800000', '400000', '2000', '1200'])
  })

  it('おかしな式はエラーにする', () => {
    for (const source of [
      '',
      '  ',
      '1+',
      '(1+2',
      '1+2)',
      '1 2',
      '*3',
      '1,000+2',
      '１+2',
      '2**3',
      'Math.max(1,2)',
      '1e3',
      '.5',
      '5.',
    ]) {
      expect(evaluateFormula(source).ok, `「${source}」`).toBe(false)
    }
  })

  it('0で割るとエラー', () => {
    expect(evaluateFormula('1/0')).toEqual({ ok: false, error: '0で割っている' })
    expect(evaluateFormula('1/(2-2)').ok).toBe(false)
  })
})

describe('parseDecimal', () => {
  it('整数と小数を分数にする', () => {
    expect(parseDecimal('1450')).toEqual({ n: 1450n, d: 1n })
    expect(parseDecimal('0.05')).toEqual({ n: 1n, d: 20n })
    expect(parseDecimal('0.400')).toEqual({ n: 2n, d: 5n })
  })
  it('数字でなければ null', () => {
    expect(parseDecimal('1,000')).toBeNull()
    expect(parseDecimal('-1')).toBeNull()
    expect(parseDecimal('')).toBeNull()
  })
})
