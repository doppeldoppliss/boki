import { describe, expect, it } from 'vitest'
import { hasNonIntegerMark } from './amount'

describe('hasNonIntegerMark（小数点・マイナスの記号）', () => {
  it('小数点とマイナスの記号（半角・全角・△▲）を見つける', () => {
    for (const text of ['2.5', '２．５', '-300', '−300', '－300', '△300', '▲300']) {
      expect(hasNonIntegerMark(text)).toBe(true)
    }
  })

  it('数字・カンマ・円・空白だけなら false', () => {
    for (const text of ['1,200', '１，２００円', ' 300 ', '']) {
      expect(hasNonIntegerMark(text)).toBe(false)
    }
  })
})
