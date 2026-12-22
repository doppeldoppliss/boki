import { describe, expect, it } from 'vitest'
import { AI_REPORT_MAX_ANSWERS, answerText, buildAiReport, responseText } from './aiReport'
import type { AiReportInput } from './aiReport'
import type { ExamAttempt } from './records'
import { makeAttempt, makeCard, makeQuestion } from './testing'
import type { ExamSet, JournalQuestion, NumericQuestion, Question, Topic } from './types'

const meta = { createdAt: '2026-12-02', updatedAt: '2026-12-02', rev: 1, author: 'claude' as const }
const base = makeQuestion('X')

const journal: JournalQuestion = {
  ...base,
  id: 'C-FIXED-001',
  type: 'journal',
  question: '備品600円を\n現金で買った。',
  choices: ['備品', '現金', '買掛金'],
  answer: { debit: [{ account: '備品', amount: 600 }], credit: [{ account: '現金', amount: 600 }] },
  explanation: '備品（資産）が600円ふえるので借方。',
}
const noEntry: JournalQuestion = { ...journal, id: 'C-FIXED-002', answer: { debit: [], credit: [] } }
const numeric: NumericQuestion = {
  ...base,
  id: 'I-STD-001',
  type: 'numeric',
  field: 'industrial',
  topic: 'standard',
  examSection: [5],
  choices: [],
  context: '標準単価 20円\n実際単価 23円',
  question: '価格差異を求めなさい。',
  answer: { values: [{ label: '価格差異', value: 300, unit: '円', direction: '借方' }, { label: '数量差異', value: 1200, unit: '円' }] },
}
const choice = makeQuestion('C-FIXED-003', { question: '正しいものを選びなさい。' })
const topics: Topic[] = [
  { id: 'fixed-assets', field: 'commercial', name: '固定資産', group: '資産', examSections: [1] },
  { id: 'standard', field: 'industrial', name: '標準原価計算', group: '原価', examSections: [5] },
  { id: 'cvp', field: 'industrial', name: 'CVP分析', group: '原価', examSections: [5] },
]

function input(over: Partial<AiReportInput> = {}): AiReportInput {
  const questions: Question[] = [journal, noEntry, numeric, choice]
  return {
    attempts: [],
    cards: new Map(),
    flags: [],
    examAttempts: [],
    questions,
    pool: questions,
    topics,
    sets: [],
    mocks: [],
    units: new Map(),
    ...over,
  }
}

const on = (day: string, n = 0) => ({ day, answeredAt: `${day}T06:00:${String(n).padStart(2, '0')}.000Z` })

describe('正解・本人の答えを文にする', () => {
  it('仕訳：借方・貸方を並べる。正解が空なら「仕訳なし」', () => {
    expect(answerText(journal)).toBe('（借）備品 600 ／（貸）現金 600')
    expect(answerText(noEntry)).toBe('仕訳なし')
    expect(
      responseText(journal, {
        type: 'journal',
        debit: [{ account: '現金', amount: 1600 }, { account: null, amount: null }],
        credit: [{ account: null, amount: 600 }, { account: '備品', amount: null }],
      }),
    ).toBe('（借）現金 1,600 ／（貸）（科目なし） 600、備品 （金額なし）')
    expect(responseText(noEntry, { type: 'journal', debit: [{ account: '仕訳なし', amount: null }], credit: [] })).toBe('仕訳なし')
    expect(responseText(journal, { type: 'journal', debit: [{ account: null, amount: null }], credit: [] })).toBe('（未入力）')
  })

  it('数値：見出し・単位・向きを付ける。入れていない値・選んでいない向きが分かる', () => {
    expect(answerText(numeric)).toBe('価格差異：300円（借方）、数量差異：1,200円')
    expect(responseText(numeric, { type: 'numeric', values: [{ value: 300, direction: '貸方' }, { value: null }] })).toBe(
      '価格差異：300円（貸方）、数量差異：（未入力）',
    )
    expect(responseText(numeric, { type: 'numeric', values: [{ value: 250 }] })).toBe('価格差異：250円（向き未選択）、数量差異：（未入力）')
  })

  it('択一、答えの記録がないとき、形が合わないとき', () => {
    expect(answerText(choice)).toBe('あ')
    expect(responseText(choice, { type: 'choice', choice: 'い' })).toBe('い')
    expect(responseText(choice, { type: 'choice', choice: null })).toBe('（未選択）')
    expect(responseText(choice, undefined)).toBe('（答えの記録なし）')
    expect(responseText(choice, { type: 'numeric', values: [] })).toBe('（答えの形が、今の問題と合わない）')
  })
})

describe('AI に読ませる記録のまとめ', () => {
  it('記録がなくても作れる', () => {
    const report = buildAiReport(input(), { today: '2026-12-21', days: 7 })
    expect(report.details).toBe(0)
    expect(report.text).toContain('まだ解答の記録がありません。')
    expect(report.text).toContain('くわしく書いた期間：直近7日（12/15〜12/21）')
    expect(report.text).toContain('## お願い')
  })

  it('期間のうちにまちがえた問題に、問題文・正解・本人の答え・解説を付ける。正解した問題・期間の外のまちがいは付けない', () => {
    const attempts = [
      makeAttempt(journal.id, 'wrong', {
        ...on('2026-12-20'),
        response: { type: 'journal', debit: [{ account: '現金', amount: 600 }], credit: [{ account: '備品', amount: 600 }] },
      }),
      makeAttempt(journal.id, 'correct', on('2026-12-21')),
      makeAttempt(choice.id, 'correct', on('2026-12-21', 1)),
      makeAttempt(numeric.id, 'wrong', on('2026-12-01')),
    ]
    const untouched = makeQuestion('I-CVP-001', { topic: 'cvp', field: 'industrial' })
    const questions = [journal, noEntry, numeric, choice, untouched]
    const report = buildAiReport(input({ attempts, questions, pool: questions, cards: new Map([[journal.id, makeCard(journal.id, { box: 2, dueDay: '2026-12-24' })]]) }), {
      today: '2026-12-21',
      days: 7,
    })
    expect(report.details).toBe(1)
    expect(report.omitted).toBe(0)
    expect(report.text).toContain('### C-FIXED-001｜固定資産（商業簿記）｜仕訳')
    // 改行は1行にまとめる
    expect(report.text).toContain('- 問題：備品600円を ／ 現金で買った。')
    expect(report.text).toContain('- 正解：（借）備品 600 ／（貸）現金 600')
    expect(report.text).toContain('- 本人の答え（12/20 ×）：（借）現金 600 ／（貸）備品 600')
    expect(report.text).toContain('- これまで：12/20× 12/21○')
    expect(report.text).toContain('- 復習箱：箱2（次は 12/24）')
    expect(report.text).toContain('- 解説：備品（資産）が600円ふえるので借方。')
    // 補足も付ける（解説に書いていない前提が、補足にあることがあるため）。仕訳は、選べた科目も付ける
    expect(report.text).toContain('- 補足：メモ')
    expect(report.text).toContain('- 選べた科目：備品、現金、買掛金')
    expect(report.text).toContain('| 大問 | 内容 | 通算 | 直近7日 |')
    expect(report.text).toContain('- 学習した日の平均：1日 1回')
    expect(report.text).toContain('- 1日の目安：まだ一度も正解していない問題が3問。1/31までに全部を一度は正解する計算で、1日に新しく1問を正解する（今日は2問）')
    expect(report.text).not.toContain('### C-FIXED-003')
    expect(report.text).not.toContain('### I-STD-001')
    // 全体の数字は、期間の外もふくめて数える
    expect(report.text).toContain('- 通算の解答：4回（○2 ×2 ？0）、正答率 2/4（50％）')
    expect(report.text).toContain('- 直近7日の解答：3回（○2 ×1 ？0）、正答率 2/3（66％）')
    expect(report.text).toContain('| 工業簿記 | 標準原価計算 | 0/1（0％） |')
    expect(report.text).toContain('まだ1問も解いていない論点：CVP分析')
    expect(report.text).toContain('- 問題の進み：全5問のうち、解いた 1問、習得 0問（箱1：0、箱2：1、箱3：0、箱4：0、箱5：0）')
  })

  it('全期間にすると、古いまちがいも付く。資料・選択肢・「わからない」・直す前の版の印', () => {
    const attempts = [
      makeAttempt(numeric.id, 'unknown', on('2026-12-01')),
      makeAttempt(choice.id, 'wrong', { ...on('2026-12-02'), rev: 0, response: { type: 'choice', choice: 'い' } }),
    ]
    const report = buildAiReport(input({ attempts }), { today: '2026-12-21', days: null })
    expect(report.details).toBe(2)
    expect(report.text).toContain('くわしく書いた期間：全期間（12/1〜12/21）')
    expect(report.text).toContain('- 資料：標準単価 20円 ／ 実際単価 23円')
    expect(report.text).toContain('- 本人の答え（12/1 ？）：「わからない」')
    expect(report.text).toContain('- 選択肢：あ ／ い')
    expect(report.text).toContain('- 本人の答え（12/2 ×）（問題を直す前の版への答え）：い')
    // 全期間のときは、通算と同じ数字になる期間の行・列を出さない
    expect(report.text).not.toContain('全期間の解答')
    expect(report.text).toContain('| 大問 | 内容 | 通算 |\n|---|---|---|\n')
    expect(report.text).toContain('| 分野 | 論点 | 通算 | 直近 | 初見 | 解いた問題 | 苦手 |')
  })

  it('くり返しまちがえている問題は、期間の外でも先に書く。本人の答えは新しいほうから決まった数まで', () => {
    const miss = (day: string, amount: number) =>
      makeAttempt(journal.id, 'wrong', {
        ...on(day),
        response: { type: 'journal', debit: [{ account: '備品', amount }], credit: [{ account: '現金', amount }] },
      })
    const attempts = [miss('2026-12-01', 100), miss('2026-12-02', 200), miss('2026-12-03', 300), miss('2026-12-04', 400), makeAttempt(choice.id, 'wrong', on('2026-12-21'))]
    const report = buildAiReport(input({ attempts }), { today: '2026-12-21', days: 1 })
    expect(report.details).toBe(2)
    expect(report.text).toContain('### C-FIXED-001｜固定資産（商業簿記）｜仕訳｜くり返しまちがい（4日）')
    expect(report.text.indexOf('### C-FIXED-001')).toBeLessThan(report.text.indexOf('### C-FIXED-003'))
    expect(AI_REPORT_MAX_ANSWERS).toBe(3)
    expect(report.text).not.toContain('備品 100')
    expect(report.text).toContain('備品 200')
    expect(report.text).toContain('備品 400')
  })

  it('上限をこえた分は書かず、何問はぶいたかを書く', () => {
    const attempts = [makeAttempt(journal.id, 'wrong', on('2026-12-21')), makeAttempt(numeric.id, 'wrong', on('2026-12-21', 1)), makeAttempt(choice.id, 'wrong', on('2026-12-21', 2))]
    const report = buildAiReport(input({ attempts }), { today: '2026-12-21', days: 7, maxDetails: 2 })
    expect(report.details).toBe(2)
    expect(report.omitted).toBe(1)
    // 固定資産は2問まちがえているが、1問ずつ順番に取るので、標準原価計算の1問が入り、固定資産の古いほうがはぶかれる
    expect(report.text).toContain('長くなるので2問までにしました。どの論点からも入るように、論点ごとに1問ずつ順番に選んでいます。ほかに1問あります（固定資産 1問）。')
    expect(report.text).toContain('### C-FIXED-003')
    expect(report.text).toContain('### I-STD-001')
    expect(report.text).not.toContain('### C-FIXED-001')
  })

  it('論点ごとにまとめ、直近の正答率が低い論点から並べる（論点の中は新しい順）', () => {
    const other = makeQuestion('C-FIXED-004')
    const questions = [journal, noEntry, numeric, choice, other]
    const attempts = [
      // 固定資産：3回のうち1回正解。標準原価計算：1回で0回正解
      makeAttempt(choice.id, 'wrong', on('2026-12-19')),
      makeAttempt(other.id, 'wrong', on('2026-12-20')),
      makeAttempt(noEntry.id, 'correct', on('2026-12-20', 1)),
      makeAttempt(numeric.id, 'wrong', on('2026-12-18')),
    ]
    const text = buildAiReport(input({ attempts, questions, pool: questions }), { today: '2026-12-21', days: 7 }).text
    const order = ['### I-STD-001', '### C-FIXED-004', '### C-FIXED-003'].map((h) => text.indexOf(h))
    expect(order.every((i) => i >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })

  it('「わからない」を押したときに入っていた答えは、そうと分かるように書く。記録がない節には「ない」と書く', () => {
    const attempts = [makeAttempt(choice.id, 'unknown', { ...on('2026-12-21'), response: { type: 'choice', choice: 'あ' } })]
    const text = buildAiReport(input({ attempts }), { today: '2026-12-21', days: 7 }).text
    expect(text).toContain('- 本人の答え（12/21 ？）：「わからない」を押したときの入力：あ')
    expect(text).toContain('印の付いた問題は、いまありません。')
    expect(text).toContain('提出した記録は、まだありません。')
    expect(text).toContain('はじめて解いて正解した問題は、箱3から始まります。')
    expect(text).toContain('本人が受ける試験は改定の前なので、今の形のまま出題範囲に入ります')
    expect(text).toContain('- かかった時間は記録していません')
    expect(text).toContain('- アプリでできること：')
  })

  it('なくなった問題の記録は数えない。疑義の印は問題文と正解を付ける', () => {
    const attempts = [makeAttempt('C-GONE-001', 'wrong', on('2026-12-21')), makeAttempt(choice.id, 'correct', on('2026-12-21', 1))]
    const report = buildAiReport(
      input({ attempts, flags: [{ questionId: choice.id, rev: 1, flaggedAt: '2026-12-21T06:00:00.000Z' }, { questionId: 'C-GONE-001', rev: 1, flaggedAt: '2026-12-21T06:00:00.000Z' }] }),
      { today: '2026-12-21', days: 7 },
    )
    expect(report.details).toBe(0)
    expect(report.text).toContain('- 通算の解答：1回（○1 ×0 ？0）')
    expect(report.text).toContain('- C-FIXED-003（固定資産）：正しいものを選びなさい。 ／ 正解：あ')
    expect(report.text).not.toContain('C-GONE-001')
  })

  it('大問まるごとは、点・時間・落とした欄の論点を書く（途中の記録は書かない）', () => {
    const { status: _s, meta: _m, ...core } = journal
    const set: ExamSet = {
      id: 'S41-001',
      part: '4-1',
      title: '工業簿記の仕訳',
      revision2027: null,
      status: 'verified',
      meta,
      instructions: '',
      materials: [],
      questions: [
        { ...core, id: 'S41-001-01' },
        { ...core, id: 'S41-001-02' },
        { ...core, id: 'S41-001-03' },
      ],
      explanation: '',
    }
    const right = { type: 'journal' as const, debit: [{ account: '備品', amount: 600 }], credit: [{ account: '現金', amount: 600 }] }
    const attempt: ExamAttempt = {
      uid: 'e1',
      kind: 'drill',
      targetId: 'S41-001',
      revs: { 'S41-001': 1 },
      attemptNo: 2,
      startedAt: '2026-12-20T06:00:00.000Z',
      updatedAt: '2026-12-20T06:07:00.000Z',
      elapsedMs: 7 * 60000,
      pauses: 0,
      responses: { 'S41-001-01': right, 'S41-001-02': right },
      finishedAt: '2026-12-20T06:07:00.000Z',
    }
    const report = buildAiReport(input({ sets: [set], examAttempts: [attempt, { ...attempt, uid: 'e2', attemptNo: 3, finishedAt: undefined }] }), {
      today: '2026-12-21',
      days: 7,
    })
    expect(report.text).toContain('- 12/20 大問まるごと S41-001（第4問(1)、2回目）：8/12点、7分（目安5分）。落とした欄：固定資産 1欄')
    expect(report.text).not.toContain('3回目')

    // 大問は新しい20回まで。はぶいたら、そう書く。模試は古くても残す。時間は画面と同じ切り上げ、解いたあとに直された問題はその旨を書く
    const many = Array.from({ length: 22 }, (_, i) => ({
      ...attempt,
      uid: `d${i}`,
      attemptNo: 100 + i,
      elapsedMs: 6 * 60000 + 1,
      revs: { 'S41-001': i === 21 ? 0 : 1 },
      finishedAt: `2027-01-${String(i + 1).padStart(2, '0')}T06:00:00.000Z`,
    }))
    const mock: ExamAttempt = { ...attempt, uid: 'm1', kind: 'mock', targetId: 'MOCK-01', attemptNo: 1, finishedAt: '2026-12-25T06:00:00.000Z' }
    const text = buildAiReport(input({ sets: [set], mocks: [{ id: 'MOCK-01', title: '模試', minutes: 90, sets: ['S41-001'] }], examAttempts: [...many, mock] }), {
      today: '2027-02-01',
      days: null,
    }).text
    expect(text).toContain('大問まるごとは22回のうち、新しい20回だけです。')
    expect(text).toContain('121回目）：8/12点、7分（目安5分）（解いたあとに問題が直された')
    expect(text).toContain('102回目）')
    expect(text).not.toContain('101回目）')
    expect(text).toContain('模試 MOCK-01（1回目）')
  })

  it('学習した日が多いときは、日ごとの解答を新しい31日だけにして、そう書く。習得した問題に過ぎた期日を書かない', () => {
    const day = (i: number) => new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10)
    const attempts = Array.from({ length: 34 }, (_, i) => makeAttempt(choice.id, i === 0 ? 'wrong' : 'correct', on(day(i))))
    const cards = new Map([[choice.id, makeCard(choice.id, { box: 5, mastered: true, dueDay: '2026-12-30' })]])
    const report = buildAiReport(input({ attempts, cards, questions: [choice], pool: [choice] }), { today: day(33), days: null })
    expect(report.text).toContain('学習した34日のうち、新しい31日だけ')
    expect(report.text.match(/^- \d+\/\d+：/gm)).toHaveLength(31)
    expect(report.text).toMatch(/^- 復習箱：習得$/m)
    expect(report.text).toContain('- 1日の目安：全部の問題を、一度は正解しました')
  })
})
