import { describe, expect, it } from 'vitest'
import { directionParts, directionText } from './direction'

describe('directionParts / directionText（向きの見せ方）', () => {
  it('差異は不利・有利を先に出し、借方・貸方をそえる', () => {
    expect(directionParts('予算差異', '借方')).toEqual({ main: '不利', sub: '借方' })
    expect(directionParts('製造間接費配賦差異', '貸方')).toEqual({ main: '有利', sub: '貸方' })
    expect(directionText('作業時間差異', '借方')).toBe('不利・借方')
    expect(directionText('賃率差異', '貸方')).toBe('有利・貸方')
  })

  it('差異でない値は借方・貸方のまま', () => {
    expect(directionParts('支店勘定の残高', '借方')).toEqual({ main: '借方' })
    expect(directionText('次期繰越', '貸方')).toBe('貸方')
  })

  it('益・損はそのまま（ラベルに差異がなくても、あっても）', () => {
    expect(directionText('為替差損益', '益')).toBe('益')
    expect(directionParts('評価差異', '損')).toEqual({ main: '損' })
  })
})
