import { describe, expect, it } from 'vitest'
import { NO_ENTRY, attemptOutcome, duplicatedAccounts, hasInput, submitBlockReason, isIncompleteLine, isNoEntryAnswer, isNoEntryResponse, usesNoEntry, hasDuplicatedAccount, isSwapped, journalCorrections, journalTotals, markJournal, markNumeric, matchesWhenMerged, missingInputs, scoreChoice, scoreJournal, scoreNumeric, scoreQuestion, unbalancedTotals, withoutBlankLines } from './scoring'
import type { JournalMarks, JournalResponse } from './scoring'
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

  it('同じ側に同じ科目を2行入れたら、合計が合っていても不正解（本試験に合わせる）', () => {
    const split: JournalResponse = {
      debit: [...sale.debit],
      credit: [
        { account: '備品', amount: 400000 },
        { account: '備品', amount: 200000 },
      ],
    }
    expect(scoreJournal(sale, split)).toBe(false)
    expect(matchesWhenMerged(sale, split)).toBe(true)
    expect(hasDuplicatedAccount(split)).toBe(true)
  })

  it('同じ科目を借方と貸方に1回ずつ使うのは正解にできる', () => {
    const both: JournalAnswer = { debit: [{ account: '仕入', amount: 300 }], credit: [{ account: '仕入', amount: 300 }] }
    expect(scoreJournal(both, { debit: [...both.debit], credit: [...both.credit] })).toBe(true)
  })

  it('duplicatedAccounts：採点で無視する行（金額なし・科目なし）は重なりに数えない', () => {
    expect([...duplicatedAccounts([
      { account: '現金', amount: 100 },
      { account: '現金', amount: null },
      { account: '現金', amount: 0 },
      { account: null, amount: 100 },
    ])]).toEqual([])
    expect([...duplicatedAccounts([
      { account: '現金', amount: 100 },
      { account: '売上', amount: 100 },
      { account: '現金', amount: 200 },
    ])]).toEqual(['現金'])
  })

  it('科目も金額も入れていない行は無視する', () => {
    expect(
      scoreJournal(sale, {
        debit: [...sale.debit, { account: null, amount: null }, { account: '', amount: 0 }],
        credit: [...sale.credit, { account: null, amount: null }],
      }),
    ).toBe(true)
  })

  it('科目と金額の片方だけを入れた行（書きかけ）が残っていると不正解', () => {
    const withLine = (line: { account: string | null; amount: number | null }) =>
      scoreJournal(sale, { debit: [...sale.debit, line], credit: [...sale.credit] })
    expect(withLine({ account: '現金', amount: null })).toBe(false)
    expect(withLine({ account: null, amount: 5000 })).toBe(false)
    expect(withLine({ account: '現金', amount: 0 })).toBe(false)
    expect(scoreJournal(sale, { debit: [...sale.debit], credit: [...sale.credit, { account: '', amount: 100 }] })).toBe(false)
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

describe('markJournal（まちがえた欄を調べる）', () => {
  const cash: JournalAnswer = {
    debit: [{ account: '現金', amount: 500 }],
    credit: [{ account: '売上', amount: 500 }],
  }
  const ok = { account: 'ok', amount: 'ok' }
  const none = { account: null, amount: null }

  it('すべて合っていれば、まちがいの欄も足りない行もない', () => {
    expect(markJournal(cash, { debit: [...cash.debit], credit: [...cash.credit] })).toEqual({
      debit: { lines: [ok], missing: 0 },
      credit: { lines: [ok], missing: 0 },
    })
  })

  it('科目だけまちがえた行は、科目の欄だけをまちがいにする', () => {
    const marks = markJournal(cash, { debit: [{ account: '当座預金', amount: 500 }], credit: [...cash.credit] })
    expect(marks.debit).toEqual({ lines: [{ account: 'wrong', amount: 'ok' }], missing: 0 })
    expect(marks.credit).toEqual({ lines: [ok], missing: 0 })
  })

  it('金額だけまちがえた行は、金額の欄だけをまちがいにする', () => {
    const marks = markJournal(cash, { debit: [{ account: '現金', amount: 400 }], credit: [...cash.credit] })
    expect(marks.debit).toEqual({ lines: [{ account: 'ok', amount: 'wrong' }], missing: 0 })
  })

  it('科目も金額もまちがえた行は、両方の欄をまちがいにする（足りない行には二重に数えない）', () => {
    const marks = markJournal(cash, { debit: [{ account: '当座預金', amount: 400 }], credit: [...cash.credit] })
    expect(marks.debit).toEqual({ lines: [{ account: 'wrong', amount: 'wrong' }], missing: 0 })
  })

  it('貸借を逆に入れたときは、両側の科目をまちがいにする', () => {
    const marks = markJournal(cash, { debit: [{ account: '売上', amount: 500 }], credit: [{ account: '現金', amount: 500 }] })
    expect(marks.debit.lines).toEqual([{ account: 'wrong', amount: 'ok' }])
    expect(marks.credit.lines).toEqual([{ account: 'wrong', amount: 'ok' }])
  })

  it('正解の行が入力されていなければ、足りない行数に数える', () => {
    const marks = markJournal(sale, {
      debit: [{ account: '備品減価償却累計額', amount: 360000 }, { account: null, amount: null }],
      credit: [...sale.credit],
    })
    expect(marks.debit).toEqual({ lines: [ok, none], missing: 2 })
  })

  it('余分な行は、科目も金額もまちがいにする', () => {
    const marks = markJournal(cash, {
      debit: [...cash.debit, { account: '仕入', amount: 100 }],
      credit: [...cash.credit],
    })
    expect(marks.debit).toEqual({ lines: [ok, { account: 'wrong', amount: 'wrong' }], missing: 0 })
  })

  it('同じ科目を2行に分けたときは、両方の行の科目をまちがいにし、金額は合計で比べる', () => {
    const split = (a: number, b: number): JournalResponse => ({
      debit: [...sale.debit],
      credit: [
        { account: '備品', amount: a },
        { account: '備品', amount: b },
      ],
    })
    const merged = { account: 'wrong', amount: 'ok' }
    expect(markJournal(sale, split(400000, 200000)).credit).toEqual({ lines: [merged, merged], missing: 0 })
    const wrong = { account: 'wrong', amount: 'wrong' }
    expect(markJournal(sale, split(400000, 100000)).credit).toEqual({ lines: [wrong, wrong], missing: 0 })
  })

  it('科目だけ入れて金額を入れ忘れた行は、金額の欄をまちがいにする', () => {
    const marks = markJournal(cash, { debit: [{ account: '現金', amount: null }], credit: [...cash.credit] })
    expect(marks.debit).toEqual({ lines: [{ account: 'ok', amount: 'wrong' }], missing: 0 })
  })

  it('金額だけ入れて科目を選び忘れた行は、科目の欄をまちがいにする', () => {
    const marks = markJournal(cash, { debit: [{ account: null, amount: 500 }], credit: [...cash.credit] })
    expect(marks.debit).toEqual({ lines: [{ account: 'wrong', amount: 'ok' }], missing: 0 })
  })

  it('正解に関係のない書きかけの行は、余分な行としてまちがいにする（空の行には色を付けない）', () => {
    const response = {
      debit: [...cash.debit, { account: '仕入', amount: null }, { account: null, amount: 300 }, { account: null, amount: null }],
      credit: [...cash.credit],
    }
    const wrong = { account: 'wrong', amount: 'wrong' }
    expect(markJournal(cash, response).debit).toEqual({ lines: [ok, wrong, wrong, none], missing: 0 })
    expect(journalCorrections(cash, response).debit.lines).toEqual([null, { extra: true }, { extra: true }, null])
  })

  it('採点が正解のときだけ、まちがいの欄と足りない行がなくなる', () => {
    const clean = (marks: JournalMarks): boolean =>
      [marks.debit, marks.credit].every((side) => side.missing === 0 && side.lines.every((l) => l.account !== 'wrong' && l.amount !== 'wrong'))
    const lines = [
      { account: '現金', amount: 500 },
      { account: '現金', amount: 200 },
      { account: '現金', amount: 300 },
      { account: '現金', amount: null },
      { account: '売上', amount: 500 },
      { account: '仕入', amount: 500 },
      { account: '仕入', amount: null },
      { account: null, amount: 500 },
      { account: null, amount: 300 },
      { account: null, amount: null },
    ]
    const sides = [[], ...lines.map((a) => [a]), ...lines.flatMap((a) => lines.map((b) => [a, b]))]
    for (const debit of sides) {
      for (const credit of sides) {
        const response = { debit, credit }
        expect(clean(markJournal(cash, response)), JSON.stringify(response)).toBe(scoreJournal(cash, response))
      }
    }
  })
})

describe('journalCorrections（まちがえた行の正しい形）', () => {
  const cash: JournalAnswer = {
    debit: [{ account: '現金', amount: 500 }],
    credit: [{ account: '売上', amount: 500 }],
  }

  it('すべて合っていれば、直すところはない', () => {
    expect(journalCorrections(cash, { debit: [...cash.debit], credit: [...cash.credit] })).toEqual({
      debit: { lines: [null], missingLines: [] },
      credit: { lines: [null], missingLines: [] },
    })
  })

  it('科目だけまちがえた行には正しい科目、金額だけまちがえた行には正しい金額を返す', () => {
    expect(journalCorrections(cash, { debit: [{ account: '当座預金', amount: 500 }], credit: [] }).debit.lines).toEqual([{ account: '現金' }])
    expect(journalCorrections(cash, { debit: [{ account: '現金', amount: 400 }], credit: [] }).debit.lines).toEqual([{ amount: 500 }])
    expect(journalCorrections(cash, { debit: [{ account: '現金', amount: null }], credit: [] }).debit.lines).toEqual([{ amount: 500 }])
    expect(journalCorrections(cash, { debit: [{ account: null, amount: 500 }], credit: [] }).debit.lines).toEqual([{ account: '現金' }])
  })

  it('科目も金額もまちがえた行には、正しい行をまるごと返す', () => {
    expect(journalCorrections(cash, { debit: [{ account: '当座預金', amount: 400 }], credit: [] }).debit.lines).toEqual([
      { account: '現金', amount: 500 },
    ])
  })

  it('入力されていない正解の行と、余分な行を返す', () => {
    const c = journalCorrections(sale, {
      debit: [{ account: '備品減価償却累計額', amount: 360000 }, { account: null, amount: null }],
      credit: [...sale.credit],
    })
    expect(c.debit.lines).toEqual([null, null])
    expect(c.debit.missingLines.map((l) => l.account)).toEqual(sale.debit.map((l) => l.account).filter((a) => a !== '備品減価償却累計額'))
    const extra = journalCorrections(cash, { debit: [...cash.debit, { account: '仕入', amount: 100 }], credit: [...cash.credit] })
    expect(extra.debit).toEqual({ lines: [null, { extra: true }], missingLines: [] })
  })

  it('色を付ける欄（markJournal）と、直し方を返す行が食い違わない', () => {
    const responses: JournalResponse[] = [
      { debit: [{ account: '売上', amount: 500 }], credit: [{ account: '現金', amount: 500 }] },
      { debit: [{ account: '現金', amount: 300 }, { account: null, amount: 500 }], credit: [{ account: '売上', amount: 500 }, { account: '仕入', amount: 200 }] },
    ]
    for (const r of responses) {
      const marks = markJournal(cash, r)
      const fixes = journalCorrections(cash, r)
      for (const side of ['debit', 'credit'] as const) {
        marks[side].lines.forEach((m, i) => {
          const wrong = m.account === 'wrong' || m.amount === 'wrong'
          expect(fixes[side].lines[i] !== null, JSON.stringify({ r, side, i })).toBe(wrong)
        })
        expect(fixes[side].missingLines.length).toBe(marks[side].missing)
      }
    }
  })
})

describe('markNumeric（まちがえた欄を調べる）', () => {
  const variance: NumericAnswer = {
    values: [
      { label: '価格差異', value: 210, unit: '円', direction: '借方' },
      { label: '標準原価', value: 4000, unit: '円' },
    ],
  }

  it('数字と向きを別々に判定する。向きを問わない値の向きは null', () => {
    expect(markNumeric(variance, { values: [{ value: 210, direction: '貸方' }, { value: 4000 }] })).toEqual([
      { value: 'ok', direction: 'wrong' },
      { value: 'ok', direction: null },
    ])
    expect(markNumeric(variance, { values: [{ value: 200, direction: '借方' }, { value: 400 }] })).toEqual([
      { value: 'wrong', direction: 'ok' },
      { value: 'wrong', direction: null },
    ])
  })

  it('未入力・向きの未選択はまちがいにする', () => {
    expect(markNumeric(variance, { values: [{ value: null }] })).toEqual([
      { value: 'wrong', direction: 'wrong' },
      { value: 'wrong', direction: null },
    ])
  })

  it('scoreNumeric の parts と食い違わない', () => {
    const inputs = [{ value: 210, direction: '借方' as const }, { value: 210, direction: '貸方' as const }, { value: 210 }, { value: 4000 }, { value: null }]
    for (const a of inputs) {
      for (const b of inputs) {
        const response = { values: [a, b] }
        const parts = markNumeric(variance, response).map((m) => m.value === 'ok' && m.direction !== 'wrong')
        expect(parts, JSON.stringify(response)).toEqual(scoreNumeric(variance, response).parts)
      }
    }
  })
})

describe('isSwapped', () => {
  const simple: JournalAnswer = {
    debit: [{ account: '製造間接費', amount: 2100 }],
    credit: [{ account: '賃金・給料', amount: 2100 }],
  }

  it('借方と貸方をそっくり入れかえた答えは true', () => {
    expect(isSwapped(simple, { debit: [...simple.credit], credit: [...simple.debit] })).toBe(true)
    expect(isSwapped(sale, { debit: [...sale.credit], credit: [...sale.debit].reverse() })).toBe(true)
  })

  it('正解の答えと、入れかえても正解にならない答えは false', () => {
    expect(isSwapped(simple, { debit: [...simple.debit], credit: [...simple.credit] })).toBe(false)
    expect(
      isSwapped(simple, {
        debit: [{ account: '賃金・給料', amount: 2000 }],
        credit: [{ account: '製造間接費', amount: 2100 }],
      }),
    ).toBe(false)
  })
})

describe('借方・貸方の合計', () => {
  const line = (account: string | null, amount: number | null) => ({ account, amount })
  it('金額を入れていない行は0として足す', () => {
    const r: JournalResponse = { debit: [line('給料', 5000)], credit: [line('所得税預り金', 400), line('普通預金', null)] }
    expect(journalTotals(r)).toEqual({ debit: 5000, credit: 400 })
  })
  it('合計が合わなければ、その合計を返す', () => {
    const r: JournalResponse = { debit: [line('給料', 5000)], credit: [line('所得税預り金', 400)] }
    expect(unbalancedTotals(r)).toEqual({ debit: 5000, credit: 400 })
  })
  it('合っていれば null', () => {
    const r: JournalResponse = { debit: [line('給料', 5000)], credit: [line('所得税預り金', 400), line('普通預金', 4600)] }
    expect(unbalancedTotals(r)).toBeNull()
  })
  it('withoutBlankLines：何も入れていない行を除き、各側に1行は残す', () => {
    const r: JournalResponse = { debit: [line(null, null), line('給料', 5000), line(null, null)], credit: [line(null, null)] }
    expect(withoutBlankLines(r)).toEqual({ debit: [line('給料', 5000)], credit: [line(null, null)] })
  })
  it('片側に金額をまだ入れていなければ null（入れている途中）', () => {
    const r: JournalResponse = { debit: [line('給料', 5000)], credit: [line('普通預金', null)] }
    expect(unbalancedTotals(r)).toBeNull()
  })
})

describe('missingInputs', () => {
  const base = {
    field: 'commercial',
    topic: 'fixed-assets',
    revision2027: null,
    status: 'verified',
    difficulty: 1,
    question: 'q',
    explanation: 'e',
    note: 'n',
    meta: { createdAt: '2026-12-02', updatedAt: '2026-12-02', rev: 1, author: 'claude' },
  } as const
  const journal: Question = { ...base, examSection: [1], id: 'C-FIXED-902', type: 'journal', choices: [], answer: sale }
  const numeric: Question = {
    ...base,
    examSection: [1],
    id: 'C-FIXED-903',
    type: 'numeric',
    choices: [],
    answer: {
      values: [
        { label: '売却損益', value: 500, unit: '円', direction: '益' },
        { label: '帳簿価額', value: 3000, unit: '円' },
      ],
    },
  }

  it('仕訳：科目だけ・金額だけの行を挙げる。空の行と、そろった行は挙げない', () => {
    expect(
      missingInputs(journal, {
        type: 'journal',
        debit: [
          { account: '未収入金', amount: 200 },
          { account: '固定資産売却損', amount: null },
          { account: null, amount: null },
        ],
        credit: [{ account: null, amount: 600 }],
      }),
    ).toEqual(['借方2行目の金額', '貸方1行目の科目'])
  })

  it('数値：空の欄と、向きを選んでいない欄を挙げる', () => {
    expect(missingInputs(numeric, { type: 'numeric', values: [{ value: 500 }, { value: null }] })).toEqual([
      '売却損益の向き（益・損）',
      '帳簿価額',
    ])
    expect(
      missingInputs(numeric, { type: 'numeric', values: [{ value: 500, direction: '損' }, { value: 3000 }] }),
    ).toEqual([])
  })
})

describe('「仕訳なし」（docs/plan.md 6章58）', () => {
  const none: JournalAnswer = { debit: [], credit: [] }
  const fee: JournalAnswer = { debit: [{ account: '支払手数料', amount: 200 }], credit: [{ account: '当座預金', amount: 200 }] }
  const noEntry: JournalResponse = { debit: [{ account: NO_ENTRY, amount: null }], credit: [{ account: null, amount: null }] }
  const blank: JournalResponse = { debit: [{ account: null, amount: null }], credit: [{ account: null, amount: null }] }

  it('正解が「仕訳なし」なら、借方の「仕訳なし」1行だけで正解', () => {
    expect(isNoEntryAnswer(none)).toBe(true)
    expect(isNoEntryResponse(noEntry)).toBe(true)
    expect(scoreJournal(none, noEntry)).toBe(true)
  })

  it('正解が「仕訳なし」でも、何も入れない答え・仕訳を入れた答え・貸方に入れた答えは不正解', () => {
    expect(scoreJournal(none, blank)).toBe(false)
    expect(scoreJournal(none, { debit: fee.debit, credit: fee.credit })).toBe(false)
    expect(scoreJournal(none, { debit: [{ account: null, amount: null }], credit: [{ account: NO_ENTRY, amount: null }] })).toBe(false)
    expect(scoreJournal(none, { debit: [{ account: NO_ENTRY, amount: null }], credit: [{ account: '当座預金', amount: 200 }] })).toBe(false)
  })

  it('正解が仕訳なら、「仕訳なし」を選んだ答えは不正解', () => {
    expect(scoreJournal(fee, noEntry)).toBe(false)
  })

  it('「仕訳なし」の行は、金額を入れなくても書きかけにしない', () => {
    expect(isIncompleteLine({ account: NO_ENTRY, amount: null })).toBe(false)
    const question = { id: 'X', type: 'journal', answer: none } as unknown as Question
    expect(missingInputs(question, { type: 'journal', ...noEntry })).toEqual([])
  })

  it('「仕訳なし」で正解したときは、まちがいの欄がない', () => {
    const marks = markJournal(none, noEntry)
    expect(marks.debit.lines[0]).toEqual({ account: 'ok', amount: null })
    expect(marks.debit.missing + marks.credit.missing).toBe(0)
    expect(journalCorrections(none, noEntry).noEntry).toBeUndefined()
  })

  it('正解が「仕訳なし」なのに仕訳を入れたら、入れた行は要らない行で、正しくは「仕訳なし」と知らせる', () => {
    const response: JournalResponse = { debit: fee.debit, credit: fee.credit }
    const marks = markJournal(none, response)
    expect(marks.debit.lines[0]?.account).toBe('wrong')
    expect(marks.credit.lines[0]?.account).toBe('wrong')
    const fix = journalCorrections(none, response)
    expect(fix.noEntry).toBe(true)
    expect(fix.debit.lines[0]).toEqual({ extra: true })
  })

  it('正解が仕訳なのに「仕訳なし」を選んだら、その行は要らない行で、正解の行は足りない行に出る', () => {
    const marks = markJournal(fee, noEntry)
    expect(marks.debit.lines[0]).toEqual({ account: 'wrong', amount: null })
    expect(marks.debit.missing).toBe(1)
    expect(marks.credit.missing).toBe(1)
    const fix = journalCorrections(fee, noEntry)
    expect(fix.debit.lines[0]).toEqual({ extra: true })
    expect(fix.debit.missingLines).toEqual([{ account: '支払手数料', amount: 200 }])
    expect(fix.noEntry).toBeUndefined()
  })

  it('「仕訳なし」を選んでいるかを見分ける', () => {
    expect(usesNoEntry(noEntry)).toBe(true)
    expect(usesNoEntry(blank)).toBe(false)
  })
})

describe('解答できるかの判断（docs/plan.md 6章42・58）', () => {
  const base = {
    field: 'commercial',
    topic: 'fixed-assets',
    revision2027: null,
    status: 'verified',
    difficulty: 1,
    question: 'q',
    explanation: 'e',
    note: 'n',
    meta: { createdAt: '2026-12-02', updatedAt: '2026-12-02', rev: 1, author: 'claude' },
  } as const
  const fee: JournalAnswer = { debit: [{ account: '支払手数料', amount: 200 }], credit: [{ account: '当座預金', amount: 200 }] }
  const journal: Question = { ...base, examSection: [1], id: 'C-FIXED-904', type: 'journal', choices: [], answer: fee }
  const numeric: Question = {
    ...base,
    examSection: [1],
    id: 'C-FIXED-905',
    type: 'numeric',
    choices: [],
    answer: { values: [{ label: '売却損益', value: 500, unit: '円', direction: '益' }] },
  }
  const choice: Question = { ...base, examSection: [1], id: 'C-FIXED-906', type: 'choice', choices: ['ア', 'イ'], answer: { choice: 'ア' } }
  const empty = { account: null, amount: null }
  const j = (debit: JournalResponse['debit'], credit: JournalResponse['credit']): JournalResponse & { type: 'journal' } => ({ type: 'journal', debit, credit })

  it('hasInput：何も入れていなければ false。科目と金額がそろった行か、「仕訳なし」があれば true', () => {
    expect(hasInput(j([empty], [empty]))).toBe(false)
    // 科目だけ・金額だけの行は、まだ「入れた」と数えない
    expect(hasInput(j([{ account: '支払手数料', amount: null }], [{ account: null, amount: 200 }]))).toBe(false)
    expect(hasInput(j([{ account: '支払手数料', amount: 200 }], [empty]))).toBe(true)
    expect(hasInput(j([{ account: NO_ENTRY, amount: null }], [empty]))).toBe(true)
    expect(hasInput({ type: 'numeric', values: [{ value: null }] })).toBe(false)
    expect(hasInput({ type: 'numeric', values: [{ value: 0 }] })).toBe(true)
    expect(hasInput({ type: 'choice', choice: null })).toBe(false)
    expect(hasInput({ type: 'choice', choice: 'イ' })).toBe(true)
  })

  it('そろった答えは押せる（まちがった答えでも、形がそろっていれば止めない）', () => {
    expect(submitBlockReason(journal, j([{ account: '支払手数料', amount: 200 }], [{ account: '当座預金', amount: 200 }]))).toBeNull()
    expect(submitBlockReason(journal, j([{ account: '当座預金', amount: 300 }, empty], [{ account: '支払手数料', amount: 300 }]))).toBeNull()
    expect(submitBlockReason(numeric, { type: 'numeric', values: [{ value: 400, direction: '損' }] })).toBeNull()
    expect(submitBlockReason(choice, { type: 'choice', choice: 'イ' })).toBeNull()
  })

  it('科目だけ・金額だけの行があれば、その欄を挙げる', () => {
    expect(submitBlockReason(journal, j([{ account: '支払手数料', amount: 200 }], [{ account: '当座預金', amount: null }]))).toBe(
      'まだ入れていない欄があります（貸方1行目の金額）',
    )
    expect(submitBlockReason(numeric, { type: 'numeric', values: [{ value: 500 }] })).toBe('まだ入れていない欄があります（売却損益の向き（益・損））')
  })

  it('借方か貸方の片方が空なら、その側を知らせる', () => {
    expect(submitBlockReason(journal, j([{ account: '支払手数料', amount: 200 }], [empty]))).toBe('貸方がまだ入っていません')
    expect(submitBlockReason(journal, j([empty, empty], [{ account: '当座預金', amount: 200 }]))).toBe('借方がまだ入っていません')
  })

  it('借方と貸方の合計が合わなければ知らせる', () => {
    expect(submitBlockReason(journal, j([{ account: '支払手数料', amount: 200 }], [{ account: '当座預金', amount: 20 }]))).toBe(
      '借方と貸方の合計が合っていません',
    )
  })

  it('「仕訳なし」は借方の1行だけなら押せる（貸方が空でもよい）。ほかの行といっしょなら、まずそれを知らせる', () => {
    expect(submitBlockReason(journal, j([{ account: NO_ENTRY, amount: null }], [empty]))).toBeNull()
    const reason = '「仕訳なし」は、借方の科目に1つだけ入れて、ほかの行は空けて解答します'
    expect(submitBlockReason(journal, j([{ account: NO_ENTRY, amount: null }], [{ account: '当座預金', amount: 200 }]))).toBe(reason)
    // 貸方で選んだとき、書きかけの行があるときも、先に「仕訳なし」の入れ方を知らせる
    expect(submitBlockReason(journal, j([empty], [{ account: NO_ENTRY, amount: null }]))).toBe(reason)
    expect(submitBlockReason(journal, j([{ account: NO_ENTRY, amount: null }, { account: '支払手数料', amount: null }], [empty]))).toBe(reason)
  })

  it('attemptOutcome：採点した答えは正解か不正解。「わからない」は、途中まで入れた答えが合っていても「わからない」のまま', () => {
    const right = j([{ account: '支払手数料', amount: 200 }], [{ account: '当座預金', amount: 200 }])
    const wrong = j([{ account: '当座預金', amount: 200 }], [{ account: '支払手数料', amount: 200 }])
    expect(attemptOutcome(journal, right)).toEqual({ result: 'correct', score: { correct: true } })
    expect(attemptOutcome(journal, wrong)).toEqual({ result: 'wrong', score: { correct: false } })
    expect(attemptOutcome(journal, null)).toEqual({ result: 'unknown', score: { correct: false } })
    expect(attemptOutcome(journal, right, true)).toEqual({ result: 'unknown', score: { correct: false } })
    // 数値は、欄ごとの正誤も返す
    expect(attemptOutcome(numeric, { type: 'numeric', values: [{ value: 500, direction: '益' }] })).toEqual({ result: 'correct', score: { correct: true, parts: [true] } })
  })
})
