import { describe, expect, it } from 'vitest'
import { formatQuestionsFile, formatSetFile } from './format'
import { loadData } from './load'

describe('formatQuestionsFile', () => {
  it('仕訳問題を決まった書式で書く', () => {
    const text = formatQuestionsFile([
      {
        meta: { rev: 1, author: 'claude', updatedAt: '2026-12-02', createdAt: '2026-12-02' },
        answer: {
          credit: [{ amount: 1000, account: '売上' }],
          debit: [{ account: '現金', amount: 1000 }],
        },
        id: 'C-X-001',
        type: 'journal',
        examSection: [1, 2],
        choices: ['現金', '売上'],
      },
    ])
    expect(text).toBe(
      [
        '[',
        '  {',
        '    "id": "C-X-001",',
        '    "type": "journal",',
        '    "examSection": [1, 2],',
        '    "choices": ["現金", "売上"],',
        '    "answer": {',
        '      "debit": [',
        '        { "account": "現金", "amount": 1000 }',
        '      ],',
        '      "credit": [',
        '        { "account": "売上", "amount": 1000 }',
        '      ]',
        '    },',
        '    "meta": { "createdAt": "2026-12-02", "updatedAt": "2026-12-02", "rev": 1, "author": "claude" }',
        '  }',
        ']',
        '',
      ].join('\n'),
    )
  })

  it('書き出した文字列を読み直すと、元のデータと同じになる', () => {
    const questions = [
      { id: 'a', type: 'choice', choices: ['い', 'ろ'], answer: { choice: 'い' }, revision2027: null },
      { id: 'b', type: 'numeric', choices: [], answer: { values: [{ label: 'x', value: 1, direction: '借方' }] } },
      { id: 'c', type: 'journal', extra: { nested: [1, { k: 'v' }] }, question: '引用符 " と \\ と改行\nを含む' },
    ]
    expect(JSON.parse(formatQuestionsFile(questions))).toEqual(questions)
  })

  it('問題が0問なら空の配列', () => {
    expect(formatQuestionsFile([])).toBe('[]\n')
  })

  it('いまの問題ファイルは、すべてこの書式どおりになっている', () => {
    const data = loadData()
    expect(data.parseIssues).toEqual([])
    expect(data.files.length).toBeGreaterThan(0)
    for (const file of data.files) {
      expect(formatQuestionsFile(file.data as unknown[]), file.path).toBe(file.text)
    }
  })
})

describe('formatSetFile', () => {
  it('いまの大問セット・模試のファイルは、すべてこの書式どおりになっている', () => {
    const data = loadData()
    for (const file of [...data.sets, ...data.mocks]) {
      expect(formatSetFile(file.data), file.path).toBe(file.text)
    }
  })
})
