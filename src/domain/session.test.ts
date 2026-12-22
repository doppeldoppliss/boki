import { describe, expect, it } from 'vitest'
import type { CardState } from './leitner'
import { buildSisterUnits } from './sisters'
import type { PickSource } from './session'
import type { Question } from './types'
import {
  beginEndless,
  chooseNext,
  dueQuestions,
  initialSetup,
  lapNumber,
  matchSetup,
  missedIds,
  nextNewTopic,
  pickForReview,
  pickNext,
  playable,
  REVIEW_LIMIT,
  reviewPool,
  shuffle,
  spreadGroups,
  startEndless,
  startRetry,
} from './session'
import { makeAttempt, makeCard, makeQuestion, seededRandom } from './testing'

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

  it('期日・箱・習得に関係なく、範囲の中からランダムに出す（過去問道場と同じ）', () => {
    const cards = cardsOf(
      makeCard('A', { box: 5, dueDay: '2026-12-01', mastered: true }),
      makeCard('B', { box: 3, dueDay: '2026-12-20' }),
      makeCard('C', { box: 2, dueDay: '2026-12-10' }), // 期日が来ている
      // D は未着手
    )
    const firsts = new Set(Array.from({ length: 40 }, (_, i) => run(cards, fixed, 1, i + 1)[0]))
    expect(firsts).toEqual(new Set(['A', 'B', 'C', 'D']))
    for (const seed of [1, 2, 3]) expect([...run(cards, fixed, 4, seed)].sort()).toEqual(['A', 'B', 'C', 'D'])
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

  it('今日まだ解いていない問題を先に出す（出題を始め直しても、さっき解いた問題がすぐまた出ない）', () => {
    // A・B は今日解いた（どの時刻帯でも学習日は 2026-12-10）
    const cards = cardsOf(
      makeCard('A', { box: 1, dueDay: '2026-12-11', lastAnsweredAt: '2026-12-10T06:00:00.000Z' }),
      makeCard('B', { box: 3, dueDay: '2026-12-17', lastAnsweredAt: '2026-12-10T06:00:00.000Z' }),
      makeCard('C', { box: 2, dueDay: '2026-12-10' }),
    )
    for (const seed of [1, 2, 3, 4, 5]) {
      const asked = run(cards, fixed, 4, seed)
      expect([...asked.slice(0, 2)].sort()).toEqual(['C', 'D'])
      expect([...asked.slice(2)].sort()).toEqual(['A', 'B'])
    }
  })

  it('まだ一度も正解していない問題を先に出す。今日まちがえた問題は、正解済みの問題よりあと（今日正解しても目安に数えないため）', () => {
    const pick = (cards: ReadonlyMap<string, CardState>, solved: ReadonlySet<string>, seed: number): string[] => {
      const random = seededRandom(seed)
      const asked: string[] = []
      for (let i = 0; i < 4; i++) {
        const next = pickNext(pool, cards, fixed, today, asked, random, undefined, solved)
        if (!next) break
        asked.push(next.id)
      }
      return asked
    }
    const none = new Map<string, CardState>()
    // A・B は前に正解した
    for (const seed of [1, 2, 3, 4, 5]) {
      const asked = pick(none, new Set(['A', 'B']), seed)
      expect([...asked.slice(0, 2)].sort()).toEqual(['C', 'D'])
    }
    // A は今日まちがえた、B は前に正解した → C・D、B、A の順
    const wrongToday = cardsOf(makeCard('A', { box: 1, dueDay: '2026-12-11', lastAnsweredAt: '2026-12-10T06:00:00.000Z' }))
    for (const seed of [1, 2, 3, 4, 5]) {
      const asked = pick(wrongToday, new Set(['B']), seed)
      expect([...asked.slice(0, 2)].sort()).toEqual(['C', 'D'])
      expect(asked.slice(2)).toEqual(['B', 'A'])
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

  it('期日が来た復習も、ほかの問題と同じようにランダムに出す', () => {
    const cards = cardsOf(makeCard('C2', { dueDay: today }))
    const firsts = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((seed) => pickNext(pool, cards, options, today, [], seededRandom(seed))?.id))
    expect(firsts.size).toBeGreaterThan(1)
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

  it('期日が来た復習より、まだ解いていない問題を先に出す', () => {
    const cards = cardsOf(makeCard('C2', { dueDay: today }))
    for (let seed = 1; seed <= 10; seed++) expect(pickNext(pool, cards, options, today, [], seededRandom(seed))?.topic).toBe('basics')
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

describe('同じ資料（groupId）の問いはばらばらに出す', () => {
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
  const groupOf = new Map(pool.map((q) => [q.id, q.groupId]))
  /** 隣どうしに同じ資料の問いが並んでいないか */
  const expectApart = (ids: string[]) => {
    for (let i = 1; i < ids.length; i++) {
      const g1 = groupOf.get(ids[i - 1] as string)
      if (g1 !== undefined) expect(groupOf.get(ids[i] as string)).not.toBe(g1)
    }
  }

  it('資料の問いも1問ずつ出し、同じ資料の問いを続けて出さない（一巡で全問）', () => {
    const orders = new Set<string>()
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const lap = run(new Map(), pool, pool.length, seed)
      expect([...lap].sort()).toEqual(pool.map((q) => q.id).sort())
      expectApart(lap)
      orders.add(lap.filter((id) => id.startsWith('G')).join())
    }
    // 資料の中の順も決まっていない（問題データの順に出すのではない）
    expect(orders.size).toBeGreaterThan(1)
  })

  it('2周目以降も、一巡してから次の周に入り、同じ資料の問いを続けて出さない', () => {
    for (const seed of [1, 2, 3, 4]) {
      const asked = run(new Map(), pool, pool.length * 3, seed)
      for (const lap of [0, 1, 2]) {
        const part = asked.slice(lap * pool.length, (lap + 1) * pool.length)
        expect([...part].sort()).toEqual(pool.map((q) => q.id).sort())
      }
      expectApart(asked)
    }
  })

  it('範囲が1つの資料の問いだけなら、続けて出すしかないので出す（同じ問いは続けない）', () => {
    const only = [g('G1', 'G-X'), g('G2', 'G-X'), g('G3', 'G-X')]
    for (const seed of [1, 2, 3]) {
      const asked = run(new Map(), only, 9, seed)
      expect(asked.length).toBe(9)
      for (let i = 1; i < asked.length; i++) expect(asked[i]).not.toBe(asked[i - 1])
    }
  })

  it('spreadGroups：同じ資料の問いが隣どうしにならないよう、できるだけ離して並べる', () => {
    const byId = new Map(pool.map((q) => [q.id, q]))
    const list = ['C', 'G3', 'G1', 'A', 'H2', 'H1', 'B', 'G2'].map((id) => byId.get(id)!)
    expect(spreadGroups(list).map((q) => q.id)).toEqual(['C', 'G3', 'A', 'G1', 'H2', 'B', 'H1', 'G2'])
    // ほかの問題が足りなければ、続くこともある
    expect(spreadGroups([byId.get('G1')!, byId.get('G2')!]).map((q) => q.id)).toEqual(['G1', 'G2'])
  })

  it('spreadGroups：離して並べられる組み合わせなら、いつも離して並べる', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const random = seededRandom(seed)
      const n = 2 + Math.floor(random() * 12)
      const list = Array.from({ length: n }, (_, i) => {
        const r = random()
        return r < 0.3 ? makeQuestion(`Q${i}`) : g(`Q${i}`, r < 0.65 ? 'G-1' : r < 0.85 ? 'G-2' : 'G-3')
      })
      const counts = new Map<string, number>()
      for (const q of list) if (q.groupId) counts.set(q.groupId, (counts.get(q.groupId) ?? 0) + 1)
      if (Math.max(0, ...counts.values()) > Math.ceil(n / 2)) continue
      const spread = spreadGroups(shuffle(list, random))
      expect(spread.length).toBe(n)
      for (let i = 1; i < n; i++) {
        const prev = spread[i - 1]?.groupId
        if (prev !== undefined) expect(spread[i]?.groupId).not.toBe(prev)
      }
    }
  })

  it('今日の復習でも、同じ資料の問いは続けて出さない', () => {
    const cards = cardsOf(...pool.map((q) => makeCard(q.id, { dueDay: '2026-12-01' })))
    for (const seed of [1, 2, 3, 4, 5]) {
      const picked = pickForReview(pool, cards, today, seededRandom(seed)).map((q) => q.id)
      expect(picked.length).toBe(pool.length)
      expectApart(picked)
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

describe('reviewPool（今日の復習に数える・出す範囲。docs/plan.md 6章91）', () => {
  const pool = [makeQuestion('A', { topic: 'fixed-assets' }), makeQuestion('B', { topic: 'process' }), makeQuestion('C', { topic: 'process' })]
  const ids = (list: Question[]) => list.map((q) => q.id)

  it('前回選んだ範囲の問題だけ。範囲の外で期日の来た問題は、範囲に戻すとまた出る', () => {
    const cards = cardsOf(makeCard('A', { dueDay: '2026-12-10' }), makeCard('B', { dueDay: '2026-12-10' }))
    const due = (topics: string[]) => ids(dueQuestions(reviewPool(pool, { topics, excludeRevised: false }), cards, '2026-12-10'))
    expect(due(['fixed-assets'])).toEqual(['A'])
    expect(due(['fixed-assets', 'process'])).toEqual(['A', 'B'])
  })

  it('範囲を選んだことがなければ、すべての問題', () => {
    expect(ids(reviewPool(pool))).toEqual(['A', 'B', 'C'])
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

  it('今日解いた問題は、あとに回す', () => {
    const cards = cardsOf(
      makeCard('A', { lastAnsweredAt: '2026-12-10T06:00:00.000Z' }),
      makeCard('B', { lastAnsweredAt: '2026-12-10T06:00:00.000Z' }),
    )
    for (const seed of [1, 2, 3]) {
      const session = startEndless(pool, cards, { topics: ['fixed-assets', 'lease'], excludeRevised: false }, now, seededRandom(seed))
      expect(session?.questionIds).toEqual(['C'])
    }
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

describe('beginEndless / chooseNext（画面からの入口）', () => {
  const pool = [makeQuestion('A'), makeQuestion('B'), makeQuestion('C'), makeQuestion('D')]
  const options = { topics: [...new Set(pool.map((q) => q.topic))], excludeRevised: false }
  const noUnits = buildSisterUnits([])
  const firstTwo = (source: PickSource, seed: number): string[] => {
    const random = seededRandom(seed)
    const asked: string[] = []
    for (let i = 0; i < 2; i++) {
      const next = chooseNext(source, options, today, asked, random)
      if (next) asked.push(next.id)
    }
    return asked.sort()
  }

  it('これまでの解答から「一度でも正解した問題」を数えて、まだ正解していない問題を先に出す', () => {
    const attempts = [makeAttempt('A', 'correct'), makeAttempt('B', 'correct')]
    for (const seed of [1, 2, 3, 4, 5]) {
      expect(firstTwo({ pool, cards: new Map(), attempts, units: noUnits }, seed)).toEqual(['C', 'D'])
    }
  })

  it('姉妹の組は1問として数える（片方を正解していれば、もう片方も正解済みとしてあとに回す）', () => {
    const units = buildSisterUnits([{ id: 'SIS-001', questions: ['A', 'B'] }])
    const attempts = [makeAttempt('A', 'correct')]
    for (const seed of [1, 2, 3, 4, 5]) {
      expect(firstTwo({ pool, cards: new Map(), attempts, units }, seed)).toEqual(['C', 'D'])
    }
  })

  it('beginEndless も同じ決まりで最初の1問を選び、範囲を覚えた出題の状態を返す', () => {
    const attempts = [makeAttempt('A', 'correct'), makeAttempt('B', 'correct'), makeAttempt('C', 'correct')]
    for (const seed of [1, 2, 3, 4, 5]) {
      const session = beginEndless({ pool, cards: new Map(), attempts, units: noUnits }, options, new Date('2026-12-10T03:00:00.000Z'), seededRandom(seed))
      expect(session?.questionIds).toEqual(['D'])
      expect(session?.setup).toEqual(options)
    }
    expect(beginEndless({ pool, cards: new Map(), attempts, units: noUnits }, { topics: [], excludeRevised: false }, new Date())).toBeNull()
  })
})

describe('直前の総ざらい（docs/plan.md 6章64）', () => {
  it('総ざらいの期間は、習得済みでしばらく解いていない問題も「今日の復習」に出る。期間の前は出ない', () => {
    const pool = [makeQuestion('OLD'), makeQuestion('RECENT'), makeQuestion('DUE')]
    const cards = new Map([
      ['OLD', makeCard('OLD', { box: 5, mastered: true, dueDay: '2027-01-01', lastAnsweredAt: '2027-01-20T03:00:00.000Z' })],
      ['RECENT', makeCard('RECENT', { box: 5, mastered: true, dueDay: '2027-01-01', lastAnsweredAt: '2027-02-20T03:00:00.000Z' })],
      ['DUE', makeCard('DUE', { box: 1, dueDay: '2027-02-27', lastAnsweredAt: '2027-02-26T03:00:00.000Z' })],
    ])
    expect(dueQuestions(pool, cards, '2027-02-26').map((q) => q.id)).toEqual([])
    expect(dueQuestions(pool, cards, '2027-02-27').map((q) => q.id)).toEqual(['OLD', 'DUE'])
    expect(
      pickForReview(pool, cards, '2027-02-27', () => 0.5)
        .map((q) => q.id)
        .sort(),
    ).toEqual(['DUE', 'OLD'])
  })
})
