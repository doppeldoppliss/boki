import { describe, expect, it } from 'vitest'
import type { ChoiceQuestion, ExamSet, JournalQuestion, NumericQuestion } from '../../src/domain/types'
import { compareBlindAnswer, compareBlindCore, describeAnswer, markVerified, toBlindQuestion, toBlindSet, toResponse } from './blind'

const base = {
  field: 'commercial',
  topic: 'fixed-assets',
  examSection: [1],
  revision2027: null,
  status: 'draft',
  difficulty: 1,
  explanation: '解説の文章',
  note: 'メモの文章',
  meta: { createdAt: '2026-12-02', updatedAt: '2026-12-02', rev: 2, author: 'claude' },
} as const

const journal: JournalQuestion = {
  ...base,
  examSection: [1],
  id: 'C-FIXED-001',
  type: 'journal',
  question: '備品を売却した。',
  choices: ['備品', '現金', '固定資産売却損', '備品減価償却累計額'],
  answer: {
    debit: [
      { account: '備品減価償却累計額', amount: 360000 },
      { account: '現金', amount: 200000 },
      { account: '固定資産売却損', amount: 40000 },
    ],
    credit: [{ account: '備品', amount: 600000 }],
  },
}

const numeric: NumericQuestion = {
  ...base,
  examSection: [5],
  id: 'I-OH-001',
  type: 'numeric',
  field: 'industrial',
  topic: 'overhead',
  question: '差異を求めなさい。',
  choices: [],
  answer: {
    values: [
      { label: '予算差異', value: 5000, unit: '円', formula: '885000-880000', direction: '貸方' },
      { label: '販売量', value: 1000, unit: '個' },
    ],
  },
}

const choice: ChoiceQuestion = {
  ...base,
  examSection: [1],
  id: 'C-FIXED-002',
  type: 'choice',
  question: 'どれか。',
  choices: ['定率法', '定額法'],
  answer: { choice: '定額法' },
}

describe('toBlindQuestion', () => {
  it('正解・解説・メモ・計算式を含めない', () => {
    for (const q of [journal, numeric, choice]) {
      const text = JSON.stringify(toBlindQuestion(q))
      expect(text).not.toContain('解説の文章')
      expect(text).not.toContain('メモの文章')
      expect(text).not.toContain('answer')
      expect(text).not.toContain('formula')
      expect(text).not.toContain('885000')
    }
    expect(JSON.stringify(toBlindQuestion(journal))).not.toContain('360000')
    expect(JSON.stringify(toBlindQuestion(numeric))).not.toContain('5000')
  })

  it('仕訳は科目の選択肢、数値は答える項目と向きの選択肢、択一は選択肢を渡す', () => {
    expect(toBlindQuestion(journal)).toMatchObject({ id: 'C-FIXED-001', rev: 2, type: 'journal' })
    expect(toBlindQuestion(journal).accountChoices?.length).toBe(4)
    expect(toBlindQuestion(numeric).asks).toEqual([
      { label: '予算差異', unit: '円', directionOptions: ['借方', '貸方'] },
      { label: '販売量', unit: '個' },
    ])
    expect(toBlindQuestion(choice).choices).toEqual([...choice.choices].sort())
  })
})

describe('compareBlindAnswer', () => {
  it('仕訳：行の順番が違っても一致', () => {
    const result = compareBlindAnswer(journal, {
      id: journal.id,
      rev: 2,
      answer: { debit: [...journal.answer.debit].reverse(), credit: journal.answer.credit },
    })
    expect(result).toEqual({ id: journal.id, outcome: 'match' })
  })

  it('仕訳：金額が違えば不一致', () => {
    const result = compareBlindAnswer(journal, {
      id: journal.id,
      rev: 2,
      answer: { debit: journal.answer.debit, credit: [{ account: '備品', amount: 590000 }] },
    })
    expect(result.outcome).toBe('mismatch')
  })

  it('数値：label で対応づけ、向きも比べる', () => {
    const answer = (direction: string) => ({
      values: [
        { label: '販売量', value: 1000 },
        { label: '予算差異', value: 5000, direction },
      ],
    })
    expect(compareBlindAnswer(numeric, { id: numeric.id, rev: 2, answer: answer('貸方') }).outcome).toBe('match')
    expect(compareBlindAnswer(numeric, { id: numeric.id, rev: 2, answer: answer('借方') }).outcome).toBe('mismatch')
  })

  it('数値：答えていない項目があれば形式不備', () => {
    const result = compareBlindAnswer(numeric, {
      id: numeric.id,
      rev: 2,
      answer: { values: [{ label: '販売量', value: 1000 }] },
    })
    expect(result.outcome).toBe('invalid')
    expect(result.reason).toContain('予算差異')
  })

  it('択一', () => {
    expect(compareBlindAnswer(choice, { id: choice.id, rev: 2, answer: { choice: '定額法' } }).outcome).toBe('match')
    expect(compareBlindAnswer(choice, { id: choice.id, rev: 2, answer: { choice: '定率法' } }).outcome).toBe('mismatch')
  })

  it('答えの形が読めなければ形式不備', () => {
    expect(compareBlindAnswer(journal, { id: journal.id, rev: 2 }).outcome).toBe('invalid')
    expect(
      compareBlindAnswer(journal, { id: journal.id, rev: 2, answer: { debit: [{ account: '現金', amount: '1' }], credit: [] } })
        .outcome,
    ).toBe('invalid')
    expect(compareBlindAnswer(choice, { id: choice.id, rev: 2, answer: { choice: 1 } }).outcome).toBe('invalid')
  })

  it('解いた版（rev）がいまの問題と違えば、答えが合っていても版ちがい', () => {
    expect(compareBlindAnswer(choice, { id: choice.id, rev: 1, answer: { choice: '定額法' } }).outcome).toBe('stale')
    expect(compareBlindAnswer(choice, { id: choice.id, answer: { choice: '定額法' } }).outcome).toBe('stale')
  })

  it('解答者の指摘（doubt）を拾う。空白だけなら無視', () => {
    const answer = { choice: '定額法' }
    expect(compareBlindAnswer(choice, { id: choice.id, rev: 2, answer, doubt: ' 条件不足 ' }).doubt).toBe('条件不足')
    expect(compareBlindAnswer(choice, { id: choice.id, rev: 2, answer, doubt: '  ' }).doubt).toBeUndefined()
  })
})

describe('markVerified', () => {
  it('status と検証情報だけを変える（rev と updatedAt はそのまま）', () => {
    const verified = markVerified(journal, 'claude-blind', '2026-12-03')
    expect(verified.status).toBe('verified')
    expect(verified.meta).toEqual({ ...journal.meta, verifiedBy: 'claude-blind', verifiedAt: '2026-12-03' })
    expect({ ...verified, status: 'draft', meta: journal.meta }).toEqual(journal)
    expect(journal.status).toBe('draft')
  })
})

describe('describeAnswer', () => {
  it('人が読める形にする', () => {
    expect(describeAnswer('journal', journal.answer)).toBe(
      '借方：備品減価償却累計額 360,000、現金 200,000、固定資産売却損 40,000\n貸方：備品 600,000',
    )
    expect(describeAnswer('numeric', numeric.answer)).toBe('予算差異＝5,000（貸方）、販売量＝1,000')
    expect(describeAnswer('choice', choice.answer)).toBe('定額法')
    expect(describeAnswer('journal', undefined)).toBe('（答えなし）')
  })
})

describe('大問セット', () => {
  const { status: _s, meta: _m, ...inner } = numeric
  const set: ExamSet = {
    id: 'S5-001',
    part: '5',
    title: '標準原価計算',
    revision2027: null,
    status: 'draft',
    meta: { createdAt: '2026-12-07', updatedAt: '2026-12-07', rev: 3, author: 'claude' },
    instructions: '次の資料から答えなさい。',
    materials: [{ kind: 'text', text: '資料の文' }],
    sheet: {
      title: '答案',
      rows: [
        { heading: '差異' },
        { label: '予算差異', blank: 'S5-001-01#0', accounts: ['製造間接費'] },
        { label: '固定の行', fixed: 1000 },
      ],
    },
    questions: [{ ...inner, id: 'S5-001-01' }],
    workings: [{ title: '整理', entry: { debit: [{ account: '製造間接費', amount: 1 }], credit: [{ account: '現金', amount: 1 }] } }],
    explanation: 'セットの解説',
  }

  it('toBlindSet：正解・解説・作問用の仕訳・欄の計算元を入れない。版はセットの rev', () => {
    const blind = toBlindSet(set)
    const text = JSON.stringify(blind)
    expect(text).not.toContain('セットの解説')
    expect(text).not.toContain('解説の文章')
    expect(text).not.toContain('885000')
    expect(text).not.toContain('workings')
    expect(text).not.toContain('accounts')
    expect(blind.sheet?.rows[1]).toEqual({ label: '予算差異', blank: 'S5-001-01#0' })
    expect(blind.questions[0]?.rev).toBe(3)
    expect(blind.questions[0]?.asks?.[0]?.directionOptions).toEqual(['借方', '貸方'])
  })

  it('compareBlindCore：セットの rev で照合する', () => {
    const answer = {
      values: [
        { label: '予算差異', value: 5000, direction: '貸方' },
        { label: '販売量', value: 1000 },
      ],
    }
    expect(compareBlindCore(set.questions[0]!, 3, { id: 'S5-001-01', rev: 3, answer }).outcome).toBe('match')
    expect(compareBlindCore(set.questions[0]!, 3, { id: 'S5-001-01', rev: 2, answer }).outcome).toBe('stale')
  })

  it('markVerified：大問セットにも使える', () => {
    const v = markVerified(set, 'claude-blind', '2026-12-08')
    expect(v.status).toBe('verified')
    expect(v.meta.rev).toBe(3)
    expect(v.meta.verifiedAt).toBe('2026-12-08')
  })
})

describe('toResponse：「仕訳なし」（docs/plan.md 6章58）', () => {
  it('金額のない「仕訳なし」の行を読める', () => {
    const q = { id: 'X', type: 'journal', choices: [], answer: { debit: [], credit: [] } } as unknown as Parameters<typeof toResponse>[0]
    expect(toResponse(q, { debit: [{ account: '仕訳なし' }], credit: [] })).toEqual({ type: 'journal', debit: [{ account: '仕訳なし', amount: null }], credit: [] })
  })
})
