import { describe, expect, it } from 'vitest'
import { scoreChoice, scoreJournal, scoreNumeric, scoreQuestion } from './scoring'
import type { JournalAnswer, NumericAnswer, Question } from './types'

const sale: JournalAnswer = {
  debit: [
    { account: '備品減価償却累計額', amount: 360000 },
    { account: '未収入金', amount: 200000 },
    { account: '固定資産売却損', amount: 40000 },
  ],
  credit: [{ account: '備品', amount: 600000 }],
}

describe('scoreJournal', () => {
  it('科目と金額がすべて一致すれば正解', () => {
    expect(scoreJournal(sale, { debit: [...sale.debit], credit: [...sale.credit] })).toBe(true)
  })

  it('行の順番が違っても正解', () => {
    expect(
      scoreJournal(sale, { debit: [...sale.debit].reverse(), credit: [...sale.credit] }),
    ).toBe(true)
  })

  it('同じ側の同じ科目は合算して比べる', () => {
    expect(
      scoreJournal(sale, {
        debit: [...sale.debit],
        credit: [
          { account: '備品', amount: 400000 },
          { account: '備品', amount: 200000 },
        ],
      }),
    ).toBe(true)
  })

  it('科目未選択・金額未入力の行は無視する', () => {
    expect(
      scoreJournal(sale, {
        debit: [
          ...sale.debit,
          { account: null, amount: null },
          { account: '現金', amount: null },
          { account: null, amount: 5000 },
          { account: '現金', amount: 0 },
        ],
        credit: [...sale.credit, { account: '', amount: 100 }],
      }),
    ).toBe(true)
  })

  it('金額が違えば不正解', () => {
    expect(
      scoreJournal(sale, {
        debit: [...sale.debit],
        credit: [{ account: '備品', amount: 600001 }],
      }),
    ).toBe(false)
  })

  it('科目が違えば不正解', () => {
    expect(
      scoreJournal(sale, {
        debit: [
          { account: '備品減価償却累計額', amount: 360000 },
          { account: '売掛金', amount: 200000 },
          { account: '固定資産売却損', amount: 40000 },
        ],
        credit: [...sale.credit],
      }),
    ).toBe(false)
  })

  it('余分な行があれば不正解', () => {
    expect(
      scoreJournal(sale, {
        debit: [...sale.debit, { account: '現金', amount: 1 }],
        credit: [...sale.credit],
      }),
    ).toBe(false)
  })

  it('行が足りなければ不正解', () => {
    expect(scoreJournal(sale, { debit: sale.debit.slice(0, 2), credit: [...sale.credit] })).toBe(
      false,
    )
  })

  it('借方と貸方を逆にしたら不正解', () => {
    expect(scoreJournal(sale, { debit: [...sale.credit], credit: [...sale.debit] })).toBe(false)
  })

  it('何も入力しなければ不正解', () => {
    expect(scoreJournal(sale, { debit: [], credit: [] })).toBe(false)
  })
})

const variances: NumericAnswer = {
  values: [
    { label: '予算差異', value: 5000, unit: '円', direction: '貸方' },
    { label: '操業度差異', value: 15000, unit: '円', direction: '借方' },
  ],
}

describe('scoreNumeric', () => {
  it('値と向きがすべて一致すれば正解', () => {
    const result = scoreNumeric(variances, {
      values: [
        { value: 5000, direction: '貸方' },
        { value: 15000, direction: '借方' },
      ],
    })
    expect(result).toEqual({ correct: true, parts: [true, true] })
  })

  it('1つでも値が違えば不正解で、どれが違うか分かる', () => {
    const result = scoreNumeric(variances, {
      values: [
        { value: 5000, direction: '貸方' },
        { value: 14999, direction: '借方' },
      ],
    })
    expect(result).toEqual({ correct: false, parts: [true, false] })
  })

  it('向きが違えば不正解', () => {
    const result = scoreNumeric(variances, {
      values: [
        { value: 5000, direction: '借方' },
        { value: 15000, direction: '借方' },
      ],
    })
    expect(result).toEqual({ correct: false, parts: [false, true] })
  })

  it('向きを問う値で向きが未選択なら不正解', () => {
    const result = scoreNumeric(variances, {
      values: [{ value: 5000 }, { value: 15000, direction: null }],
    })
    expect(result.correct).toBe(false)
  })

  it('向きを問わない値は、向きを無視する', () => {
    const answer: NumericAnswer = { values: [{ label: '販売量', value: 1000, unit: '個' }] }
    expect(scoreNumeric(answer, { values: [{ value: 1000 }] }).correct).toBe(true)
    expect(scoreNumeric(answer, { values: [{ value: 1000, direction: '借方' }] }).correct).toBe(
      true,
    )
  })

  it('未入力や入力の数が足りないときは不正解', () => {
    expect(scoreNumeric(variances, { values: [{ value: null }, { value: null }] }).correct).toBe(
      false,
    )
    expect(scoreNumeric(variances, { values: [{ value: 5000, direction: '貸方' }] }).correct).toBe(
      false,
    )
  })

  it('入力が多すぎるときも不正解', () => {
    const result = scoreNumeric(variances, {
      values: [
        { value: 5000, direction: '貸方' },
        { value: 15000, direction: '借方' },
        { value: 1 },
      ],
    })
    expect(result.correct).toBe(false)
  })
})

describe('scoreChoice', () => {
  it('正解の選択肢と一致すれば正解', () => {
    expect(scoreChoice({ choice: '先入先出法' }, { choice: '先入先出法' })).toBe(true)
  })
  it('違う選択肢・未選択は不正解', () => {
    expect(scoreChoice({ choice: '先入先出法' }, { choice: '移動平均法' })).toBe(false)
    expect(scoreChoice({ choice: '先入先出法' }, { choice: null })).toBe(false)
  })
})

describe('scoreQuestion', () => {
  const base = {
    field: 'commercial',
    topic: 'fixed-assets',
    examSection: [1],
    revision2027: null,
    status: 'draft',
    difficulty: 1,
    question: 'q',
    explanation: 'e',
    note: 'n',
    meta: { createdAt: '2026-12-02', updatedAt: '2026-12-02', rev: 1, author: 'claude' },
  } as const

  const journal: Question = {
    ...base,
    examSection: [1],
    id: 'C-FIXED-900',
    type: 'journal',
    choices: [],
    answer: sale,
  }
  const choice: Question = {
    ...base,
    examSection: [1],
    id: 'C-FIXED-901',
    type: 'choice',
    choices: ['a', 'b'],
    answer: { choice: 'a' },
  }

  it('形式に合った採点をする', () => {
    expect(
      scoreQuestion(journal, { type: 'journal', debit: sale.debit, credit: sale.credit }).correct,
    ).toBe(true)
    expect(scoreQuestion(choice, { type: 'choice', choice: 'b' }).correct).toBe(false)
  })

  it('問題と回答の形式が食い違っていたらエラーにする', () => {
    expect(() => scoreQuestion(journal, { type: 'choice', choice: 'a' })).toThrow()
  })
})
