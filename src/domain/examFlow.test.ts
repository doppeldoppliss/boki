import { describe, expect, it } from 'vitest'
import {
  availableMocks,
  choiceOrder,
  drillSets,
  drillsOfPart,
  lastFinished,
  nextAttemptNo,
  takenMockSetIds,
  unfinishedAttempt,
  weeklyDrills,
} from './examFlow'
import type { ExamAttempt } from './records'
import type { ExamSet, MockExam } from './types'

function set(id: string, part: ExamSet['part'], status: ExamSet['status'] = 'verified'): ExamSet {
  return {
    id,
    part,
    title: id,
    revision2027: null,
    status,
    meta: { createdAt: '2026-12-07', updatedAt: '2026-12-07', rev: 1, author: 'claude' },
    instructions: '',
    materials: [],
    questions: [],
    explanation: '',
  }
}

function attempt(overrides: Partial<ExamAttempt>): ExamAttempt {
  return {
    uid: 'u',
    kind: 'drill',
    targetId: 'S3-001',
    revs: {},
    attemptNo: 1,
    startedAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
    elapsedMs: 0,
    pauses: 0,
    responses: {},
    ...overrides,
  }
}

const mockSets = ['S1-101', 'S2-101', 'S3-101', 'S41-101', 'S42-101', 'S5-101']
const mock: MockExam = { id: 'MOCK-01', title: '模試 第1回', minutes: 90, sets: mockSets }

describe('availableMocks', () => {
  it('中のセットが全部 verified の模試だけ。開発用の設定なら draft も', () => {
    const sets = new Map(mockSets.map((id) => [id, set(id, '1')]))
    expect(availableMocks([mock], sets, false)).toEqual([mock])
    sets.set('S3-101', set('S3-101', '3', 'draft'))
    expect(availableMocks([mock], sets, false)).toEqual([])
    expect(availableMocks([mock], sets, true)).toEqual([mock])
    sets.delete('S5-101')
    expect(availableMocks([mock], sets, true)).toEqual([])
  })
})

describe('受験の回数と途中の記録', () => {
  const list = [
    attempt({ uid: 'a', finishedAt: '2026-12-10T01:00:00.000Z' }),
    attempt({ uid: 'b', finishedAt: '2026-12-11T01:00:00.000Z' }),
    attempt({ uid: 'c', updatedAt: '2026-12-12T00:00:00.000Z' }),
    attempt({ uid: 'd', targetId: 'S5-001', finishedAt: '2026-12-12T01:00:00.000Z' }),
  ]
  it('次は何回目か、途中の記録、最後の提出', () => {
    expect(nextAttemptNo(list, 'drill', 'S3-001')).toBe(3)
    expect(nextAttemptNo(list, 'mock', 'S3-001')).toBe(1)
    expect(unfinishedAttempt(list, 'drill', 'S3-001')?.uid).toBe('c')
    expect(unfinishedAttempt(list, 'drill', 'S5-001')).toBeNull()
    expect(lastFinished(list, 'drill', 'S3-001')?.uid).toBe('b')
  })
})

describe('drillSets', () => {
  it('練習用のセットと、受けたあとの模試の大問を、大問の順に出す。draft は出さない', () => {
    const sets = [set('S5-001', '5'), set('S3-001', '3'), set('S3-002', '3', 'draft'), set('S3-101', '3'), set('S1-101', '1')]
    expect(drillSets(sets, new Set(), false).map((s) => s.id)).toEqual(['S3-001', 'S5-001'])
    const taken = takenMockSetIds(
      [attempt({ kind: 'mock', targetId: 'MOCK-01', finishedAt: '2026-12-10T01:00:00.000Z' })],
      new Map([[mock.id, mock]]),
    )
    expect(drillSets(sets, taken, false).map((s) => s.id)).toEqual(['S1-101', 'S3-001', 'S3-101', 'S5-001'])
  })

  it('途中の模試は、受けたことにしない', () => {
    expect(takenMockSetIds([attempt({ kind: 'mock', targetId: 'MOCK-01' })], new Map([[mock.id, mock]])).size).toBe(0)
  })
})

describe('choiceOrder', () => {
  it('同じ受験・同じ問いなら同じ並び。中身は変わらない', () => {
    const choices = ['あ', 'い', 'う', 'え', 'お', 'か', 'き', 'く']
    const a = choiceOrder(choices, 'uid1', 'S1-001-01')
    expect(choiceOrder(choices, 'uid1', 'S1-001-01')).toEqual(a)
    expect([...a].sort()).toEqual([...choices].sort())
  })
})

describe('drillsOfPart（大問まるごとの一覧を大問でしぼる）', () => {
  const sets = [set('S1-001', '1'), set('S2-001', '2'), set('S2-002', '2'), set('S3-001', '3')]
  const ids = (list: ExamSet[]) => list.map((s) => s.id)

  it('選んだ大問のセットだけ。all はすべて', () => {
    expect(ids(drillsOfPart(sets, '2', []))).toEqual(['S2-001', 'S2-002'])
    expect(ids(drillsOfPart(sets, 'all', []))).toEqual(['S1-001', 'S2-001', 'S2-002', 'S3-001'])
    expect(drillsOfPart(sets, '5', [])).toEqual([])
  })

  it('解いている途中のセットを先に出す（提出したものは途中に入れない）', () => {
    const attempts = [attempt({ targetId: 'S2-002' }), attempt({ uid: 'v', targetId: 'S3-001', finishedAt: '2026-12-10T01:00:00.000Z' })]
    expect(ids(drillsOfPart(sets, '2', attempts))).toEqual(['S2-002', 'S2-001'])
    expect(ids(drillsOfPart(sets, 'all', attempts))).toEqual(['S2-002', 'S1-001', 'S2-001', 'S3-001'])
  })
})

describe('weeklyDrills（今週解いた大問まるごとの本数。docs/plan.md 6章71）', () => {
  /** 端末の現地時間で作った日時（学習日は現地時間で決まるので、UTC でも日本時間でも同じ結果になるように） */
  const at = (month: number, date: number, hour: number) => new Date(2026, month - 1, date, hour, 0).toISOString()

  it('月曜から今日までに提出した大問を数える。途中のもの・先週のものは数えない', () => {
    const attempts = [
      attempt({ uid: 'a', finishedAt: at(12, 14, 12) }), // 月曜
      attempt({ uid: 'b', targetId: 'S2-001', finishedAt: at(12, 16, 22) }), // 水曜
      attempt({ uid: 'c', targetId: 'S5-001' }), // 途中
      attempt({ uid: 'd', finishedAt: at(12, 13, 20) }), // 先週の日曜
    ]
    // 2026年12月17日は木曜
    expect(weeklyDrills(attempts, '2026-12-17')).toEqual({ weekStart: '2026-12-14', drills: 2, mocks: 0, target: null })
  })

  it('同じセットの2回目も1本。模試は別に数える', () => {
    const attempts = [
      attempt({ uid: 'a', finishedAt: at(12, 15, 12) }),
      attempt({ uid: 'b', attemptNo: 2, finishedAt: at(12, 16, 12) }),
      attempt({ uid: 'm', kind: 'mock', targetId: 'MOCK-01', finishedAt: at(12, 19, 12) }),
    ]
    expect(weeklyDrills(attempts, '2026-12-20')).toMatchObject({ drills: 2, mocks: 1 })
  })

  it('日付は午前4時に変わる（月曜の午前2時に提出した分は、前の週の日曜）', () => {
    const attempts = [attempt({ uid: 'a', finishedAt: at(12, 21, 2) }), attempt({ uid: 'b', finishedAt: at(12, 21, 5) })]
    expect(weeklyDrills(attempts, '2026-12-21')).toMatchObject({ weekStart: '2026-12-21', drills: 1 })
    expect(weeklyDrills(attempts, '2026-12-20')).toMatchObject({ weekStart: '2026-12-14', drills: 1 })
  })

  it('目安は1月4日の週から週1本、2月1日の週から3月31日まで週3本（docs/plan.md 6章91）', () => {
    expect(weeklyDrills([], '2027-01-03').target).toBeNull()
    expect(weeklyDrills([], '2027-01-04').target).toBe(1)
    expect(weeklyDrills([], '2027-01-31').target).toBe(1)
    expect(weeklyDrills([], '2027-02-01').target).toBe(3)
    expect(weeklyDrills([], '2027-03-31').target).toBe(3)
    expect(weeklyDrills([], '2027-04-05').target).toBeNull()
  })
})
