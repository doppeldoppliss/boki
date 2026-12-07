import { describe, expect, it } from 'vitest'
import type { CardState } from './leitner'
import {
  dueQuestions,
  initialSetup,
  keepGroupsTogether,
  lapNumber,
  matchSetup,
  missedIds,
  nextNewTopic,
  pickForReview,
  pickNext,
  playable,
  REVIEW_LIMIT,
  shuffle,
  startEndless,
  startRetry,
} from './session'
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

  it('上限を超えたら、箱の小さい問題（直前にまちがえた問題）を、期日の古い問題より先に選ぶ', () => {
    const many = Array.from({ length: REVIEW_LIMIT + 10 }, (_, i) => makeQuestion(`Q${i}`))
    const manyCards = cardsOf(
      ...many.map((q, i) =>
        i < 5 ? makeCard(q.id, { box: 1, dueDay: '2026-12-10' }) : makeCard(q.id, { box: 3, dueDay: '2026-12-01' }),
      ),
    )
    const picked = pickForReview(many, manyCards, today, seededRandom(1)).map((q) => q.id)
    expect(picked.length).toBe(REVIEW_LIMIT)
    for (const id of ['Q0', 'Q1', 'Q2', 'Q3', 'Q4']) expect(picked).toContain(id)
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

  it('大問を選ぶと、その大問の問題だけを出す。選ばなければしぼらない', () => {
    const byPart = [
      makeQuestion('P1', { examSection: [1] }),
      makeQuestion('P13', { examSection: [1, 3] }),
      makeQuestion('P3', { examSection: [3] }),
      makeQuestion('P4', { examSection: [4] }),
    ]
    const base = { topics: ['fixed-assets'], excludeRevised: false }
    expect(matchSetup(byPart, { ...base, parts: ['3'] }).map((q) => q.id)).toEqual(['P13', 'P3'])
    expect(matchSetup(byPart, { ...base, parts: ['1', '4-2'] }).map((q) => q.id)).toEqual(['P1', 'P13', 'P4'])
    expect(matchSetup(byPart, { ...base, parts: [] }).map((q) => q.id)).toEqual(['P1', 'P13', 'P3', 'P4'])
    expect(matchSetup(byPart, base).map((q) => q.id)).toEqual(['P1', 'P13', 'P3', 'P4'])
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

describe('まだ解いていない問題は、ふだんは範囲の中からばらばらに出す', () => {
  const pool = [makeQuestion('B1', { topic: 'basics' }), makeQuestion('B2', { topic: 'basics' }), makeQuestion('C1', { topic: 'closing' }), makeQuestion('C2', { topic: 'closing' })]
  const options = { topics: ['closing', 'basics'], excludeRevised: false }

  it('下の論点の新しい問題も、最初から出る', () => {
    const firsts = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((seed) => pickNext(pool, new Map(), options, today, [], seededRandom(seed))?.topic))
    expect(firsts).toEqual(new Set(['basics', 'closing']))
  })

  it('期日が来た復習は、新しい問題より先に出す', () => {
    const cards = cardsOf(makeCard('C2', { dueDay: today }))
    for (let seed = 1; seed <= 10; seed++) expect(pickNext(pool, cards, options, today, [], seededRandom(seed))?.id).toBe('C2')
  })

  it('前回の設定から引き継ぐ（論点の順を選んでいなければ、ばらばらのまま）', () => {
    expect(initialSetup(pool, options).order).toBeUndefined()
    expect(initialSetup(pool, { ...options, order: 'topic' }).order).toBe('topic')
    expect(initialSetup(pool, { topics: ['gone'], excludeRevised: false, order: 'topic' }).order).toBe('topic')
  })
})

describe('論点の順を選んだときは、まだ解いていない問題を論点の並びの上から出す', () => {
  const basics = [makeQuestion('B1', { topic: 'basics' }), makeQuestion('B2', { topic: 'basics' })]
  const closing = [makeQuestion('C1', { topic: 'closing' }), makeQuestion('C2', { topic: 'closing' })]
  const pool = [...basics, ...closing]
  const options = { topics: ['closing', 'basics'], excludeRevised: false, order: 'topic' as const }

  it('上の論点の新しい問題を解き終えるまで、下の論点の新しい問題は出さない', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const random = seededRandom(seed)
      const first = pickNext(pool, new Map(), options, today, [], random)
      const second = pickNext(pool, new Map(), options, today, [first?.id ?? ''], random)
      expect([first?.topic, second?.topic]).toEqual(['basics', 'basics'])
    }
  })

  it('期日が来た復習は、論点にかかわらず新しい問題より先に出す', () => {
    const cards = cardsOf(makeCard('C2', { dueDay: today }))
    expect(pickNext(pool, cards, options, today, [], seededRandom(3))?.id).toBe('C2')
  })

  it('上の論点を解き終えていれば、下の論点から出す', () => {
    const cards = cardsOf(makeCard('B1', { box: 2, dueDay: '2026-12-13' }), makeCard('B2', { box: 2, dueDay: '2026-12-13' }))
    expect(pickNext(pool, cards, options, today, [], seededRandom(5))?.topic).toBe('closing')
  })

  it('nextNewTopic：範囲の中で次に出る新しい問題の論点', () => {
    expect(nextNewTopic(pool, new Map())).toBe('basics')
    const cards = cardsOf(makeCard('B1'), makeCard('B2'))
    expect(nextNewTopic(pool, cards)).toBe('closing')
    expect(nextNewTopic(pool, cardsOf(makeCard('B1'), makeCard('B2'), makeCard('C1'), makeCard('C2')))).toBeNull()
  })
})

describe('同じ資料（groupId）の問いを続けて出す', () => {
  const g = (id: string, groupId: string) => makeQuestion(id, { groupId, context: '資料' })
  const pool = [
    makeQuestion('A'),
    g('G1', 'G-X'),
    g('G2', 'G-X'),
    g('G3', 'G-X'),
    makeQuestion('B'),
    g('H1', 'G-Y'),
    g('H2', 'G-Y'),
    makeQuestion('C'),
  ]
  const all = { topics: ['fixed-assets'], excludeRevised: false }
  const run = (cards: ReadonlyMap<string, CardState>, questions: typeof pool, n: number, seed: number): string[] => {
    const random = seededRandom(seed)
    const asked: string[] = []
    for (let i = 0; i < n; i++) {
      const next = pickNext(questions, cards, all, today, asked, random)
      if (!next) break
      asked.push(next.id)
    }
    return asked
  }
  /** 並びの中で、グループの問いが問題データの順に連続しているか */
  const expectTogether = (asked: string[], ids: string[]) => {
    const start = asked.indexOf(ids[0] as string)
    expect(start).toBeGreaterThanOrEqual(0)
    expect(asked.slice(start, start + ids.length)).toEqual(ids)
  }

  it('資料の問いは、問題データの順に、ほかの問題をはさまずに出す', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const lap = run(new Map(), pool, pool.length, seed)
      expect([...lap].sort()).toEqual(pool.map((q) => q.id).sort())
      expectTogether(lap, ['G1', 'G2', 'G3'])
      expectTogether(lap, ['H1', 'H2'])
    }
  })

  it('今日の分が残っているあいだは、資料の中でも期日が来た問いだけを出す（期日前の問いははさまない）', () => {
    // G1・G3 は期日が来ている。G2・H1・H2・C は期日前。A・B はまだ解いていない
    const due = new Set(['G1', 'G3'])
    const cards = cardsOf(
      ...pool
        .filter((q) => q.id !== 'A' && q.id !== 'B')
        .map((q) => makeCard(q.id, { box: 3, dueDay: due.has(q.id) ? '2026-12-01' : '2026-12-20' })),
    )
    for (const seed of [1, 2, 3, 4, 5]) {
      const asked = run(cards, pool, 4, seed)
      expect(asked.slice(0, 2)).toEqual(['G1', 'G3'])
      expect([...asked.slice(2)].sort()).toEqual(['A', 'B'])
    }
  })

  it('資料の途中の問いだけ期日が来ているときは、その問いから出す', () => {
    const cards = cardsOf(
      ...pool.map((q) => makeCard(q.id, { box: 3, dueDay: q.id === 'G3' ? '2026-12-01' : '2026-12-20' })),
    )
    for (const seed of [1, 2, 3]) expect(run(cards, pool, 1, seed)).toEqual(['G3'])
  })

  it('今日の分を解き終えたあとの練習では、資料の残りの問いも続けて出す', () => {
    // 期日が来ているのは G2 だけ。ほかはすべて期日前
    const cards = cardsOf(
      ...pool.map((q) => makeCard(q.id, { box: 3, dueDay: q.id === 'G2' ? '2026-12-01' : '2026-12-20' })),
    )
    for (const seed of [1, 2, 3]) expect(run(cards, pool, 3, seed)).toEqual(['G2', 'G1', 'G3'])
  })

  it('2周目以降も、資料ごとにまとめて出す', () => {
    for (const seed of [1, 2, 3, 4]) {
      const asked = run(new Map(), pool, pool.length * 3, seed)
      for (const lap of [0, 1, 2]) {
        const part = asked.slice(lap * pool.length, (lap + 1) * pool.length)
        expect([...part].sort()).toEqual(pool.map((q) => q.id).sort())
        expectTogether(part, ['G1', 'G2', 'G3'])
        expectTogether(part, ['H1', 'H2'])
      }
      for (let i = 1; i < asked.length; i++) expect(asked[i]).not.toBe(asked[i - 1])
    }
  })

  it('範囲が1つの資料の問いだけでも、順番に出し続ける', () => {
    const only = [g('G1', 'G-X'), g('G2', 'G-X'), g('G3', 'G-X')]
    for (const seed of [1, 2, 3]) {
      expect(run(new Map(), only, 9, seed)).toEqual(['G1', 'G2', 'G3', 'G1', 'G2', 'G3', 'G1', 'G2', 'G3'])
    }
  })

  it('keepGroupsTogether：資料の問いを、最初に出てきた位置にまとめて並べる', () => {
    const byId = new Map(pool.map((q) => [q.id, q]))
    const list = ['C', 'G3', 'A', 'H2', 'G1', 'B', 'H1'].map((id) => byId.get(id)!)
    expect(keepGroupsTogether(list, pool).map((q) => q.id)).toEqual(['C', 'G1', 'G3', 'A', 'H1', 'H2', 'B'])
  })

  it('今日の復習でも、同じ資料の問いは続けて出す', () => {
    const cards = cardsOf(...pool.map((q) => makeCard(q.id, { dueDay: '2026-12-01' })))
    for (const seed of [1, 2, 3, 4, 5]) {
      const picked = pickForReview(pool, cards, today, seededRandom(seed)).map((q) => q.id)
      expect(picked.length).toBe(pool.length)
      expectTogether(picked, ['G1', 'G2', 'G3'])
      expectTogether(picked, ['H1', 'H2'])
    }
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

describe('initialSetup（出題設定の初期値）', () => {
  const pool = [makeQuestion('A', { topic: 'fixed-assets' }), makeQuestion('B', { topic: 'lease', revision2027: 'changed2027' }), makeQuestion('C', { topic: 'lease' })]

  it('前回の設定がなければ、問題のある論点をすべて選ぶ', () => {
    expect(initialSetup(pool)).toEqual({ topics: ['fixed-assets', 'lease'], excludeRevised: false })
  })

  it('前回の設定を引き継ぎ、出題できる問題がなくなった論点は外す', () => {
    expect(initialSetup(pool, { topics: ['lease', 'gone'], excludeRevised: true })).toEqual({ topics: ['lease'], excludeRevised: true })
  })

  it('前回の設定に合う問題が1問もなければ、すべての論点に戻す', () => {
    expect(initialSetup(pool, { topics: ['gone'], excludeRevised: false })).toEqual({ topics: ['fixed-assets', 'lease'], excludeRevised: false })
    expect(initialSetup([], { topics: ['lease'], excludeRevised: false })).toEqual({ topics: [], excludeRevised: false })
  })

  it('前回選んだ大問も引き継ぐ。合う問題がなければ、大問のしぼり込みも外す', () => {
    expect(initialSetup(pool, { topics: ['lease'], excludeRevised: false, parts: ['1'] })).toEqual({ topics: ['lease'], excludeRevised: false, parts: ['1'] })
    expect(initialSetup(pool, { topics: ['lease'], excludeRevised: false, parts: [] })).toEqual({ topics: ['lease'], excludeRevised: false })
    expect(initialSetup(pool, { topics: ['lease'], excludeRevised: false, parts: ['5'] })).toEqual({ topics: ['fixed-assets', 'lease'], excludeRevised: false })
  })
})

describe('startEndless（問数を決めない出題を始める）', () => {
  const pool = [makeQuestion('A', { topic: 'fixed-assets' }), makeQuestion('B', { topic: 'lease' }), makeQuestion('C', { topic: 'lease' })]
  // 端末の時刻で 2026-12-10 の朝9時（どの時刻帯で動かしても、学習日は today と同じ 2026-12-10 になる）
  const now = new Date(2026, 11, 10, 9, 0)

  it('最初の1問だけを選び、出題設定を持たせる', () => {
    const options = { topics: ['lease'], excludeRevised: false }
    const session = startEndless(pool, new Map(), options, now, seededRandom(1))
    expect(session).toMatchObject({ mode: 'custom', index: 0, results: [], setup: options, startedAt: now.toISOString() })
    expect(session?.questionIds).toHaveLength(1)
    expect(['B', 'C']).toContain(session?.questionIds[0])
  })

  it('復習の期日が来た問題から始める', () => {
    const cards = cardsOf(makeCard('C', { box: 1, dueDay: today }))
    const session = startEndless(pool, cards, { topics: ['fixed-assets', 'lease'], excludeRevised: false }, now, seededRandom(1))
    expect(session?.questionIds).toEqual(['C'])
  })

  it('設定に合う問題がなければ null', () => {
    expect(startEndless(pool, new Map(), { topics: [], excludeRevised: false }, now)).toBeNull()
  })
})

describe('missedIds・startRetry（まちがえた問題だけ解き直す）', () => {
  const now = new Date('2026-12-10T03:00:00.000Z')
  const done = {
    questionIds: ['A', 'B', 'C', 'B', 'D', 'E'],
    results: ['wrong', 'unknown', 'correct', 'wrong', 'correct'] as const,
  }

  it('まちがえた問題と「わからない」の問題を、出た順に1回ずつ。まだ解いていない問題は入れない', () => {
    expect(missedIds({ ...done, results: [...done.results] })).toEqual(['A', 'B'])
  })

  it('まちがえた問題で、問数を決める出題を始める', () => {
    expect(startRetry({ ...done, results: [...done.results] }, now)).toEqual({
      mode: 'retry',
      questionIds: ['A', 'B'],
      index: 0,
      results: [],
      startedAt: now.toISOString(),
    })
  })

  it('まちがえた問題がなければ null', () => {
    expect(startRetry({ questionIds: ['A', 'B'], results: ['correct', 'correct'] }, now)).toBeNull()
  })
})
