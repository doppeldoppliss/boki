import { describe, expect, it } from 'vitest'
import type { CardState } from './leitner'
import { dueQuestions, lapNumber, matchSetup, pickForReview, pickNext, playable, REVIEW_LIMIT, shuffle } from './session'
import { makeCard, makeQuestion, seededRandom } from './testing'

const today = '2026-12-10'
const cardsOf = (...cards: CardState[]) => new Map(cards.map((c) => [c.questionId, c]))

describe('shuffle', () => {
  it('中身は同じで、元の配列は変えない', () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8]
    const result = shuffle(items, seededRandom(1))
    expect([...result].sort()).toEqual(items)
    expect(items).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(result).not.toEqual(items)
  })
  it('同じ乱数なら同じ並びになる', () => {
    expect(shuffle([1, 2, 3, 4, 5], seededRandom(7))).toEqual(shuffle([1, 2, 3, 4, 5], seededRandom(7)))
  })
  it('空・1個でも動く', () => {
    expect(shuffle([])).toEqual([])
    expect(shuffle(['a'])).toEqual(['a'])
  })
})

describe('playable', () => {
  const pool = [
    makeQuestion('A', { status: 'verified' }),
    makeQuestion('B', { status: 'draft' }),
    makeQuestion('C', { status: 'retired' }),
  ]
  it('ふだんは verified だけ', () => {
    expect(playable(pool, false).map((q) => q.id)).toEqual(['A'])
  })
  it('開発用スイッチで draft も出す。retired は出さない', () => {
    expect(playable(pool, true).map((q) => q.id)).toEqual(['A', 'B'])
  })
})

describe('dueQuestions / pickForReview', () => {
  const pool = [makeQuestion('A'), makeQuestion('B'), makeQuestion('C'), makeQuestion('D'), makeQuestion('E', { meta: { ...makeQuestion('E').meta, rev: 2 } })]
  const cards = cardsOf(
    makeCard('A', { dueDay: '2026-12-10' }), // 今日が期日
    makeCard('B', { dueDay: '2026-12-11' }), // まだ
    makeCard('C', { dueDay: '2026-12-01', mastered: true }), // 習得
    // D は未着手
    makeCard('E', { dueDay: '2026-12-30' }), // 期日前だが問題が修正された
    makeCard('Z', { dueDay: '2026-12-01' }), // 問題がなくなった記録
  )

  it('期日が来た問題と、修正された問題だけを選ぶ', () => {
    expect(dueQuestions(pool, cards, today).map((q) => q.id)).toEqual(['A', 'E'])
    expect(pickForReview(pool, cards, today, seededRandom(1)).map((q) => q.id).sort()).toEqual(['A', 'E'])
  })

  it('上限を超えたら、期日の古いものを優先する', () => {
    const many = Array.from({ length: REVIEW_LIMIT + 10 }, (_, i) => makeQuestion(`Q${i}`))
    const manyCards = cardsOf(
      ...many.map((q, i) => makeCard(q.id, { dueDay: i < 10 ? '2026-12-09' : '2026-12-01' })),
    )
    const picked = pickForReview(many, manyCards, today, seededRandom(1))
    expect(picked.length).toBe(REVIEW_LIMIT)
    expect(picked.some((q) => Number(q.id.slice(1)) < 10)).toBe(false)
  })
})

describe('matchSetup / pickNext', () => {
  const pool = [
    makeQuestion('A', { topic: 'fixed-assets' }),
    makeQuestion('B', { topic: 'fixed-assets' }),
    makeQuestion('C', { topic: 'fixed-assets' }),
    makeQuestion('D', { topic: 'fixed-assets' }),
    makeQuestion('L', { topic: 'lease', revision2027: 'changed2027' }),
    makeQuestion('N', { topic: 'receivables', revision2027: 'removed2027' }),
    makeQuestion('S', { topic: 'securities' }),
  ]
  const fixed = { topics: ['fixed-assets'], excludeRevised: false }

  /** 解答で復習箱が変わらないものとして、n問ぶん続けて選ぶ */
  const run = (cards: ReadonlyMap<string, CardState>, options: typeof fixed, n: number, seed: number): string[] => {
    const random = seededRandom(seed)
    const asked: string[] = []
    for (let i = 0; i < n; i++) {
      const next = pickNext(pool, cards, options, today, asked, random)
      if (!next) break
      asked.push(next.id)
    }
    return asked
  }

  it('選んだ論点の問題だけを出す', () => {
    const options = { topics: ['fixed-assets', 'lease'], excludeRevised: false }
    expect(matchSetup(pool, options).map((q) => q.id)).toEqual(['A', 'B', 'C', 'D', 'L'])
  })

  it('2027年改定で廃止・変更の問題を除ける', () => {
    const options = { topics: ['fixed-assets', 'lease', 'receivables'], excludeRevised: true }
    expect(matchSetup(pool, options).map((q) => q.id)).toEqual(['A', 'B', 'C', 'D'])
  })

  it('期日が来た問題 → 未着手 → 期日前（箱が小さい順）→ 習得 の順に優先する', () => {
    const cards = cardsOf(
      makeCard('A', { box: 5, dueDay: '2026-12-01', mastered: true }),
      makeCard('B', { box: 3, dueDay: '2026-12-20' }),
      makeCard('C', { box: 2, dueDay: '2026-12-10' }), // 期日が来ている
      // D は未着手
    )
    for (const seed of [1, 2, 3, 4, 5]) {
      expect(run(cards, fixed, 4, seed)).toEqual(['C', 'D', 'B', 'A'])
    }
  })

  it('全問を一巡してから2周目に入り、問数の上限なく出し続ける', () => {
    for (const seed of [1, 2, 3]) {
      const asked = run(new Map(), fixed, 12, seed)
      expect(asked.length).toBe(12)
      for (const lap of [0, 1, 2]) {
        expect([...asked.slice(lap * 4, lap * 4 + 4)].sort()).toEqual(['A', 'B', 'C', 'D'])
      }
    }
  })

  it('同じ問題を2問続けて出さない（周の変わり目でも）', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const asked = run(new Map(), fixed, 40, seed)
      for (let i = 1; i < asked.length; i++) expect(asked[i]).not.toBe(asked[i - 1])
    }
  })

  it('2周目は、間違えて箱1に戻った問題から出す', () => {
    const cards = cardsOf(
      makeCard('A', { box: 2, dueDay: '2026-12-13' }),
      makeCard('B', { box: 1, dueDay: '2026-12-11' }), // この出題で間違えた
      makeCard('C', { box: 2, dueDay: '2026-12-13' }),
      makeCard('D', { box: 3, dueDay: '2026-12-17' }),
    )
    for (const seed of [1, 2, 3]) {
      expect(pickNext(pool, cards, fixed, today, ['B', 'A', 'D', 'C'], seededRandom(seed))?.id).toBe('B')
    }
  })

  it('設定に合う問題がなければ null。1問しかなければ、その問題を出し続ける', () => {
    expect(pickNext(pool, new Map(), { topics: [], excludeRevised: false }, today, [])).toBeNull()
    const one = { topics: ['securities'], excludeRevised: false }
    expect(run(new Map(), one, 3, 1)).toEqual(['S', 'S', 'S'])
  })

  it('同じ優先度の中では順番が混ざる', () => {
    const orders = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => run(new Map(), fixed, 4, seed).join('')))
    expect(orders.size).toBeGreaterThan(1)
  })
})

describe('lapNumber', () => {
  it('その位置の問題が何回目の出題かを返す', () => {
    const ids = ['A', 'B', 'C', 'B', 'A', 'B']
    expect(ids.map((_, i) => lapNumber(ids, i))).toEqual([1, 1, 1, 2, 2, 3])
    expect(lapNumber(ids, 10)).toBe(1)
    expect(lapNumber([], 0)).toBe(1)
  })
})
