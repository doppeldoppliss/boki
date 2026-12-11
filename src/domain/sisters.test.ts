import { describe, expect, it } from 'vitest'
import type { CardState } from './leitner'
import { pickForReview, pickNext, startEndless } from './session'
import { buildSisterUnits, shareSisterCards, unitAttempts, unitKey, unitPool } from './sisters'
import { makeCard, makeQuestion, seededRandom } from './testing'
import type { Attempt } from './records'

const today = '2026-12-10'
const cardsOf = (...cards: CardState[]) => new Map(cards.map((c) => [c.questionId, c]))
const units = buildSisterUnits([{ id: 'SIS-001', questions: ['A1', 'A2'] }])
const pool = [makeQuestion('A1'), makeQuestion('B'), makeQuestion('A2'), makeQuestion('C')]
const all = { topics: ['fixed-assets'], excludeRevised: false }

const attempt = (questionId: string, answeredAt: string, result: Attempt['result'] = 'correct'): Attempt => ({
  uid: `${questionId}-${answeredAt}`,
  questionId,
  rev: 1,
  answeredAt,
  day: answeredAt.slice(0, 10),
  result,
})

describe('buildSisterUnits・unitKey', () => {
  it('組の問題は組の目印、組にない問題は自分のID', () => {
    expect(unitKey(units, 'A1')).toBe('SIS-001')
    expect(unitKey(units, 'A2')).toBe('SIS-001')
    expect(unitKey(units, 'B')).toBe('B')
    expect(unitKey(undefined, 'A1')).toBe('A1')
  })
})

describe('shareSisterCards（組で復習箱を共有する）', () => {
  it('組の中でいちばん最近解いた問題の記録を、組の全問に当てる', () => {
    const cards = cardsOf(
      makeCard('A1', { box: 4, dueDay: '2026-12-20', lastAnsweredAt: '2026-12-01T10:00:00.000Z' }),
      makeCard('A2', { box: 1, dueDay: '2026-12-11', lastAnsweredAt: '2026-12-09T10:00:00.000Z' }),
    )
    const shared = shareSisterCards(pool, cards, units)
    expect(shared.get('A1')).toMatchObject({ box: 1, dueDay: '2026-12-11', questionId: 'A2' })
    expect(shared.get('A2')).toMatchObject({ box: 1, dueDay: '2026-12-11', questionId: 'A2' })
  })

  it('組の片方しか解いていなくても、もう片方は解いたことになる', () => {
    const shared = shareSisterCards(pool, cardsOf(makeCard('A1', { box: 3 })), units)
    expect(shared.get('A2')).toMatchObject({ box: 3, questionId: 'A1', rev: 1 })
    expect(shared.has('B')).toBe(false)
  })

  it('元の問題が修正されていたら、組のどれも「修正された問題」として出し直す', () => {
    const revised = [makeQuestion('A1', { meta: { ...makeQuestion('A1').meta, rev: 2 } }), makeQuestion('A2')]
    const shared = shareSisterCards(revised, cardsOf(makeCard('A1', { rev: 1, mastered: true })), units)
    expect(shared.get('A1')?.rev).toBe(-1)
    expect(shared.get('A2')?.rev).toBe(-1)
  })

  it('組で最後に解いたのが姉妹のほうでも、修正した問題を出し直す（修正した側を先に出す）', () => {
    const revised = [makeQuestion('A1', { meta: { ...makeQuestion('A1').meta, rev: 2 } }), makeQuestion('A2'), makeQuestion('B')]
    const cards = cardsOf(
      makeCard('A1', { rev: 1, box: 4, dueDay: '2026-12-20', lastAnsweredAt: '2026-12-08T10:00:00.000Z' }),
      makeCard('A2', { rev: 1, box: 4, dueDay: '2026-12-20', lastAnsweredAt: '2026-12-09T10:00:00.000Z' }),
    )
    const shared = shareSisterCards(revised, cards, units)
    expect(shared.get('A1')?.rev).toBe(-1)
    expect(shared.get('A2')?.rev).toBe(-1)
    for (let seed = 1; seed <= 5; seed++) {
      expect(pickForReview(revised, shared, today, seededRandom(seed), units).map((q) => q.id)).toEqual(['A1'])
    }
    // 直した問題を解き直したら、組はふつうにもどる
    const after = cardsOf(makeCard('A1', { rev: 2, box: 1, dueDay: '2026-12-11', lastAnsweredAt: '2026-12-10T10:00:00.000Z' }), cards.get('A2')!)
    const again = shareSisterCards(revised, after, units)
    expect(again.get('A2')).toMatchObject({ rev: 1, questionId: 'A1', box: 1 })
    expect(pickForReview(revised, again, today, seededRandom(1), units)).toEqual([])
  })
})

describe('unitPool・unitAttempts（組を1問と数える）', () => {
  it('組からは一覧で最初の1問だけを残す', () => {
    expect(unitPool(pool, units).map((q) => q.id)).toEqual(['A1', 'B', 'C'])
  })

  it('解答の記録を組の代表のIDにそろえる', () => {
    const attempts = [attempt('A2', '2026-12-01T10:00:00.000Z'), attempt('B', '2026-12-01T11:00:00.000Z')]
    expect(unitAttempts(attempts, pool, units).map((a) => a.questionId)).toEqual(['A1', 'B'])
  })
})

describe('出題：姉妹の組は1問として出す', () => {
  const run = (cards: ReadonlyMap<string, CardState>, n: number, seed: number): string[] => {
    const random = seededRandom(seed)
    const asked: string[] = []
    for (let i = 0; i < n; i++) {
      const next = pickNext(pool, cards, all, today, asked, random, units)
      if (!next) break
      asked.push(next.id)
    }
    return asked
  }

  it('一巡のあいだ、組からは1問だけ出る（組＋ほかの2問で3問が一巡）', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const lap = run(new Map(), 3, seed)
      expect(lap.filter((id) => id.startsWith('A'))).toHaveLength(1)
      expect(lap).toContain('B')
      expect(lap).toContain('C')
    }
  })

  it('組の中では、前回解いた問題とは別の問題を出す', () => {
    const shared = shareSisterCards(pool, cardsOf(makeCard('A1', { box: 3, dueDay: '2026-12-20' })), units)
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const lap = run(shared, 3, seed)
      expect(lap.filter((id) => id.startsWith('A'))).toEqual(['A2'])
    }
  })

  it('組の片方を今日解いていたら、もう片方もあとに回す', () => {
    const shared = shareSisterCards(pool, cardsOf(makeCard('A1', { lastAnsweredAt: '2026-12-10T06:00:00.000Z' })), units)
    for (const seed of [1, 2, 3]) {
      const session = startEndless(pool, shared, all, new Date(2026, 11, 10, 9, 0), seededRandom(seed), units)
      expect(['B', 'C']).toContain(session?.questionIds[0])
    }
  })

  it('今日の復習でも、期日の来た組からは1問だけ出す（前回と別の問題）', () => {
    const shared = shareSisterCards(pool, cardsOf(makeCard('A2', { dueDay: '2026-12-01' }), makeCard('B', { dueDay: '2026-12-01' })), units)
    for (const seed of [1, 2, 3, 4]) {
      expect(pickForReview(pool, shared, today, seededRandom(seed), units).map((q) => q.id).sort()).toEqual(['A1', 'B'])
    }
  })
})

describe('lapNumber：姉妹の組は1問と数える', () => {
  it('組の別の問題が出ても、2周目と数える', async () => {
    const { lapNumber } = await import('./session')
    expect(lapNumber(['A1', 'B', 'A2'], 2, units)).toBe(2)
    expect(lapNumber(['A1', 'B', 'A2'], 2)).toBe(1)
  })
})
