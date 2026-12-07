import { describe, expect, it } from 'vitest'
import {
  firstUnanswered,
  inputIssues,
  isMockSetId,
  missedByTopic,
  partOfSetId,
  pointsPerUnit,
  scoreMock,
  scoreSet,
  totalUnits,
  verdictOf,
} from './examScore'
import type { QuestionResponse } from './scoring'
import type { ExamSection, ExamSet, SetQuestion } from './types'

const base = {
  field: 'commercial' as const,
  topic: 'closing',
  examSection: [3] as ExamSection[],
  revision2027: null,
  difficulty: 2 as const,
  question: '問',
  explanation: '解説。',
  note: '',
}

function numeric(id: string, values: number[], topic = 'closing'): SetQuestion {
  return {
    ...base,
    topic,
    id,
    type: 'numeric',
    choices: [],
    answer: { values: values.map((value, i) => ({ label: `欄${i + 1}`, value })) },
  }
}

function journal(id: string, part: '1' | '4-1' = '1'): SetQuestion {
  return {
    ...base,
    field: part === '1' ? 'commercial' : 'industrial',
    topic: part === '1' ? 'fixed-assets' : 'materials',
    examSection: [part === '1' ? 1 : 4],
    id,
    type: 'journal',
    choices: ['現金', '売上'],
    answer: { debit: [{ account: '現金', amount: 100 }], credit: [{ account: '売上', amount: 100 }] },
  }
}

function makeSet(id: string, part: ExamSet['part'], questions: SetQuestion[]): ExamSet {
  return {
    id,
    part,
    title: 'セット',
    revision2027: null,
    status: 'verified',
    meta: { createdAt: '2026-12-07', updatedAt: '2026-12-07', rev: 1, author: 'claude' },
    instructions: '指示',
    materials: [],
    questions,
    explanation: '全体の解説',
  }
}

const num = (...values: (number | null)[]): QuestionResponse => ({
  type: 'numeric',
  values: values.map((value) => ({ value })),
})
const okJournal: QuestionResponse = {
  type: 'journal',
  debit: [{ account: '現金', amount: 100 }],
  credit: [{ account: '売上', amount: 100 }],
}

describe('欄の数と1欄の点', () => {
  it('数値問題は値1つが1欄。第3問20点を10欄で割ると1欄2点', () => {
    const set = makeSet('S3-001', '3', [numeric('S3-001-01', [1, 2, 3, 4]), numeric('S3-001-02', [5, 6, 7, 8, 9, 10])])
    expect(totalUnits(set)).toBe(10)
    expect(pointsPerUnit(set)).toBe(2)
  })
  it('第1問は仕訳5問で1問4点', () => {
    const set = makeSet('S1-001', '1', [1, 2, 3, 4, 5].map((n) => journal(`S1-001-0${n}`)))
    expect(pointsPerUnit(set)).toBe(4)
  })
  it('割り切れないときは null', () => {
    const set = makeSet('S5-001', '5', [numeric('S5-001-01', [1, 2, 3, 4, 5])])
    expect(pointsPerUnit(set)).toBeNull()
  })
})

describe('scoreSet', () => {
  const set = makeSet('S3-001', '3', [numeric('S3-001-01', [100, 200, 300, 400]), numeric('S3-001-02', [1, 2, 3, 4, 5, 6])])

  it('欄ごとに部分点。未入力は0点で、入力した欄の数も数える', () => {
    const score = scoreSet(set, {
      'S3-001-01': num(100, 999, null, 400),
      'S3-001-02': num(1, 2, 3, 4, 5, 6),
    })
    expect(score.points).toBe(16) // 正解8欄×2点
    expect(score.maxPoints).toBe(20)
    expect(score.answered).toBe(9)
    expect(score.units.filter((u) => u.correct)).toHaveLength(8)
  })

  it('答えがない問いは全部の欄が0点', () => {
    const score = scoreSet(set, {})
    expect(score.points).toBe(0)
    expect(score.answered).toBe(0)
    expect(score.units).toHaveLength(10)
  })

  it('向きを問う欄は、金額と向きの両方が合って点', () => {
    const q = numeric('S5-001-01', [100, 200])
    if (q.type !== 'numeric') throw new Error()
    q.answer.values[0]!.direction = '借方'
    const s = makeSet('S5-001', '5', [q, numeric('S5-001-02', [1, 2, 3, 4])])
    const score = scoreSet(s, {
      'S5-001-01': { type: 'numeric', values: [{ value: 100, direction: '貸方' }, { value: 200 }] },
    })
    expect(score.units[0]?.correct).toBe(false)
    expect(score.units[1]?.correct).toBe(true)
    expect(score.points).toBe(2)
  })

  it('仕訳は1問まるごとで4点。同じ側に同じ科目2行は不正解', () => {
    const s = makeSet('S1-001', '1', [1, 2, 3, 4, 5].map((n) => journal(`S1-001-0${n}`)))
    const twice: QuestionResponse = {
      type: 'journal',
      debit: [
        { account: '現金', amount: 60 },
        { account: '現金', amount: 40 },
      ],
      credit: [{ account: '売上', amount: 100 }],
    }
    const score = scoreSet(s, { 'S1-001-01': okJournal, 'S1-001-02': twice })
    expect(score.points).toBe(4)
    expect(score.answered).toBe(2)
  })

  it('形式のちがう答えは0点（入力なし扱い）', () => {
    const score = scoreSet(set, { 'S3-001-01': { type: 'choice', choice: 'あ' } })
    expect(score.points).toBe(0)
    expect(score.answered).toBe(0)
  })
})

describe('scoreMock と判定', () => {
  it('大問の点を足し、75点以上は safe、70〜74点は narrow、70点未満は short', () => {
    expect(verdictOf(75)).toBe('safe')
    expect(verdictOf(74)).toBe('narrow')
    expect(verdictOf(70)).toBe('narrow')
    expect(verdictOf(69)).toBe('short')

    const s1 = makeSet('S1-101', '1', [1, 2, 3, 4, 5].map((n) => journal(`S1-101-0${n}`)))
    const s41 = makeSet('S41-101', '4-1', [1, 2, 3].map((n) => journal(`S41-101-0${n}`, '4-1')))
    const result = scoreMock([s1, s41], {
      'S1-101-01': okJournal,
      'S1-101-02': okJournal,
      'S41-101-01': okJournal,
    })
    expect(result.points).toBe(12)
    expect(result.maxPoints).toBe(32)
    expect(result.parts.map((p) => p.points)).toEqual([8, 4])
  })
})

describe('missedByTopic', () => {
  it('落とした欄を論点ごとに多い順に数える', () => {
    const set = makeSet('S2-001', '2', [
      numeric('S2-001-01', [1, 2, 3, 4, 5], 'consolidation'),
      numeric('S2-001-02', [1, 2, 3, 4, 5], 'equity'),
    ])
    const score = scoreSet(set, { 'S2-001-01': num(1, 2, 3, 4, 5), 'S2-001-02': num(1, 0, 0, 4, 5) })
    expect(missedByTopic([set], [score])).toEqual([{ topic: 'equity', count: 2 }])
  })
})

describe('提出前の知らせ（inputIssues・firstUnanswered）', () => {
  const withDirection: SetQuestion = {
    ...base,
    id: 'S5-001-01',
    type: 'numeric',
    choices: [],
    answer: { values: [{ label: '価格差異', value: 200, direction: '借方' }, { label: '数量差異', value: 100, direction: '貸方' }] },
  }
  const set = makeSet('S5-001', '5', [withDirection, journal('S5-001-02')])

  it('数字だけ入れて向きを選んでいない欄と、科目だけ・金額だけの行を返す', () => {
    const issues = inputIssues(set, {
      'S5-001-01': { type: 'numeric', values: [{ value: 200 }, { value: 100, direction: '貸方' }] },
      'S5-001-02': { type: 'journal', debit: [{ account: '現金', amount: null }], credit: [{ account: null, amount: 100 }] },
    })
    expect(issues.map((i) => [i.questionId, i.index])).toEqual([
      ['S5-001-01', 0],
      ['S5-001-02', 0],
      ['S5-001-02', 0],
    ])
    expect(issues[0]?.text).toBe('価格差異の向き（借方・貸方）')
    expect(issues[1]?.text).toContain('借方1行目の金額')
    expect(issues[2]?.text).toContain('貸方1行目の科目')
  })

  it('何も入れていない欄は知らせに入れない（未入力の欄として別に数える）', () => {
    expect(inputIssues(set, {})).toEqual([])
    expect(inputIssues(set, { 'S5-001-01': { type: 'numeric', values: [{ value: null }, { value: null }] } })).toEqual([])
  })

  it('まだ何も入れていない最初の欄を返す', () => {
    expect(firstUnanswered(scoreSet(set, {}))).toEqual({ questionId: 'S5-001-01', index: 0 })
    expect(firstUnanswered(scoreSet(set, { 'S5-001-01': num(200, null) }))).toEqual({ questionId: 'S5-001-01', index: 1 })
    expect(
      firstUnanswered(scoreSet(set, { 'S5-001-01': num(200, 100), 'S5-001-02': okJournal })),
    ).toBeNull()
  })
})

describe('セットIDの読み方', () => {
  it('大問と、模試用かどうか', () => {
    expect(partOfSetId('S3-001')).toBe('3')
    expect(partOfSetId('S41-002')).toBe('4-1')
    expect(partOfSetId('S42-101')).toBe('4-2')
    expect(partOfSetId('S6-001')).toBeNull()
    expect(isMockSetId('S3-001')).toBe(false)
    expect(isMockSetId('S3-101')).toBe(true)
  })
})
