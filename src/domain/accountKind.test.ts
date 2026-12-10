import { describe, expect, it } from 'vitest'
import { accountKindLabel, journalAccountKinds } from './accountKind'
import type { AccountCategory } from './types'

describe('accountKindLabel', () => {
  it('5つの分類と、評価勘定は「資産のマイナス」', () => {
    expect(accountKindLabel('未収入金', 'asset')).toBe('資産')
    expect(accountKindLabel('減価償却累計額', 'contra-asset')).toBe('資産のマイナス')
    expect(accountKindLabel('買掛金', 'liability')).toBe('負債')
    expect(accountKindLabel('資本金', 'equity')).toBe('純資産')
    expect(accountKindLabel('売上', 'revenue')).toBe('収益')
    expect(accountKindLabel('固定資産売却損', 'expense')).toBe('費用')
  })

  it('工業の原価の勘定・その他・マスタにない科目には付けない', () => {
    expect(accountKindLabel('賃金', 'cost')).toBeNull()
    expect(accountKindLabel('現金過不足', 'other')).toBeNull()
    expect(accountKindLabel('知らない科目', undefined)).toBeNull()
  })

  it('1つの分類で言い切れない科目には付けない', () => {
    expect(accountKindLabel('売上割戻', 'revenue')).toBeNull()
    expect(accountKindLabel('仕入割戻', 'expense')).toBeNull()
    expect(accountKindLabel('為替差損益', 'revenue')).toBeNull()
    expect(accountKindLabel('法人税等調整額', 'expense')).toBeNull()
    expect(accountKindLabel('還付法人税等', 'expense')).toBeNull()
  })
})

describe('journalAccountKinds', () => {
  const master = new Map<string, AccountCategory>([
    ['減価償却累計額', 'contra-asset'],
    ['未収入金', 'asset'],
    ['固定資産売却損', 'expense'],
    ['備品', 'asset'],
    ['賃金', 'cost'],
  ])
  const categoryOf = (name: string) => master.get(name)

  it('並びのまま、同じ科目は1回、付けない科目は除く', () => {
    expect(
      journalAccountKinds(['減価償却累計額', '未収入金', '固定資産売却損', '賃金', '備品', '未収入金'], categoryOf),
    ).toEqual([
      { account: '減価償却累計額', kind: '資産のマイナス' },
      { account: '未収入金', kind: '資産' },
      { account: '固定資産売却損', kind: '費用' },
      { account: '備品', kind: '資産' },
    ])
  })

  it('付けられる科目がなければ空', () => {
    expect(journalAccountKinds(['賃金'], categoryOf)).toEqual([])
  })
})
