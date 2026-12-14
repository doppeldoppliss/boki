import { describe, expect, it } from 'vitest'
import { annotateExplanation, type ExplainedQuestion, type ExplainPart } from './explainNumbers'

function journal(overrides: Partial<ExplainedQuestion> = {}): ExplainedQuestion {
  return {
    type: 'journal',
    question: 'X2年4月1日（期首）、備品（取得原価6,000円、減価償却累計額3,600円、記帳方法は間接法）を2,000円で売却し、代金は月末に受け取ることとした。',
    answer: {
      debit: [
        { account: '減価償却累計額', amount: 3600 },
        { account: '未収入金', amount: 2000 },
        { account: '固定資産売却損', amount: 400 },
      ],
      credit: [{ account: '備品', amount: 6000 }],
    },
    explanation:
      '備品を貸方に6,000円、減価償却累計額を借方に3,600円記入します。帳簿価額は6,000円−3,600円＝2,400円で、これを2,000円で売ったので差額400円が固定資産売却損です。帳簿価額2,400円より安く売っています。',
    ...overrides,
  } as ExplainedQuestion
}

function numeric(context: string, question: string, explanation: string, values: { label: string; value: number; unit?: string }[]): ExplainedQuestion {
  return { type: 'numeric', context, question, explanation, answer: { values } }
}

/** 注釈の付いた数字だけを「数字 → 種類:文」の形で並べる */
function notes(sentences: ExplainPart[][]): string[] {
  return sentences.flat().flatMap((p) => (p.sources.length === 0 ? [] : [`${p.text} → ${p.sources.map((s) => `${s.kind}:${s.text}`).join(' ｜ ')}`]))
}

describe('annotateExplanation', () => {
  it('文をつなげると、もとの解説に戻る（1文ずつに分ける）', () => {
    const q = journal()
    const sentences = annotateExplanation(q)
    expect(sentences).toHaveLength(3)
    expect(sentences.map((parts) => parts.map((p) => p.text).join('')).join('')).toBe(q.explanation)
  })

  it('問題文の同じ数字は、まわりの句ごと引く。正解の金額は、借方・貸方と科目を出す', () => {
    expect(notes(annotateExplanation(journal())).slice(0, 2)).toEqual([
      '6,000円 → question:取得原価6,000円 ｜ answer:貸方 備品',
      '3,600円 → question:減価償却累計額3,600円 ｜ answer:借方 減価償却累計額',
    ])
  })

  it('句の前の、文のかっこ書きは「（…）」にちぢめる', () => {
    expect(notes(annotateExplanation(journal()))).toContain('2,000円 → question:備品（…）を2,000円で売却し ｜ answer:借方 未収入金')
  })

  it('式の答えそのものには付けず、あとで同じ数字が出てきたときに式を出す', () => {
    const all = notes(annotateExplanation(journal()))
    expect(all.filter((n) => n.startsWith('2,400円'))).toEqual(['2,400円 → formula:帳簿価額は6,000円−3,600円＝2,400円'])
  })

  it('式の答えそのものには、問題文にたまたまある同じ数字を出さない', () => {
    const q = numeric('繰越利益剰余金 600円\n法人税等は税引前当期純利益の30％', '法人税等を求めなさい。', '法人税等は2,000円×30％＝600円です。', [
      { label: '法人税等', value: 600, unit: '円' },
    ])
    expect(notes(annotateExplanation(q))).toEqual(['30％ → question:法人税等は税引前当期純利益の30％', '600円 → answer:法人税等'])
  })

  it('たどれない数字（式を書かずに出した途中の数）には付けない', () => {
    const q = numeric('', '販売単価は20円、変動費は12円である。貢献利益を求めなさい。', '販売単価20円から変動費12円を引いた8円が残り、2個で16円です。', [
      { label: '貢献利益', value: 8, unit: '円' },
    ])
    expect(notes(annotateExplanation(q))).toEqual(['20円 → question:販売単価は20円', '12円 → question:変動費は12円である', '8円 → answer:貢献利益'])
  })

  it('単位がちがう同じ数は別のものとして扱う（100個と100円）', () => {
    const q = numeric('', '帳簿棚卸数量は100個、1個あたりの原価は10円である。', '棚卸減耗損は100円です。帳簿は100個です。', [{ label: '売上総利益', value: 1920, unit: '円' }])
    expect(notes(annotateExplanation(q))).toEqual(['100個 → question:帳簿棚卸数量は100個'])
  })

  it('単位のない3けた以上の数は「円」と同じに見る（資料が円を省いているとき）', () => {
    const q = numeric('［資料］当期の製造原価の資料（円）\n材料：期首400、仕入3,000、期末600\n経費：減価償却費600、電力料400', '当期の材料費を求めなさい。', '期首400円に仕入3,000円を足します。', [
      { label: '材料費', value: 2800, unit: '円' },
    ])
    expect(notes(annotateExplanation(q))).toEqual(['400円 → question:材料：期首400 ｜ question:経費：…電力料400', '3,000円 → question:材料：期首400、仕入3,000'])
  })

  it('資料の折り返し（字下げした続きの行）をまたいで句を取る。字下げした表の行は1行ずつ', () => {
    const wrapped = numeric('［未処理事項］当期に土地（帳簿価額\n　3,000円）を3,800円で売却し、代金\n　は普通預金に入金された', '売却益を求めなさい。', '帳簿価額3,000円の土地を3,800円で売りました。', [
      { label: '固定資産売却益', value: 800, unit: '円' },
    ])
    expect(notes(annotateExplanation(wrapped))).toEqual(['3,000円 → question:帳簿価額3,000円', '3,800円 → question:当期に土地（…）を3,800円で売却し'])

    const table = numeric('月別の販売量と総原価\n　1月：120個、5,400円\n　2月：160個、6,200円', '変動費率を求めなさい。', '1月は120個で5,400円です。', [{ label: '変動費', value: 20, unit: '円' }])
    expect(notes(annotateExplanation(table))).toEqual(['120個 → question:1月：120個', '5,400円 → question:1月：120個、5,400円'])
  })

  it('日付・「3分の1」・「1個あたり」・指図書の番号は、数字として拾わない', () => {
    const q = numeric('', 'X2年4月1日に、#101の製品3個のうち3分の1を1個あたり40円で売った。耐用年数は5年である。', 'X2年4月1日に#101の3分の1を1個あたり40円で売りました。5年で割ります。3個です。', [
      { label: '売上', value: 40, unit: '円' },
    ])
    expect(notes(annotateExplanation(q))).toEqual(['40円 → question:#101の製品3個のうち3分の1を1個あたり40円で売った ｜ answer:売上', '5年 → question:耐用年数は5年である', '3個 → question:#101の製品3個のうち3分の1を1個あた…'])
  })

  it('同じ数字が問題文の何か所にもあるときは、ちがう句を3つまで出す。同じ句は1回だけ', () => {
    const q = numeric('A：直接労務費300円\nB：直接労務費300円\nC：間接労務費300円\nD：経費300円\nE：経費300円', '合計を求めなさい。', '300円を足します。', [{ label: '合計', value: 1500, unit: '円' }])
    expect(notes(annotateExplanation(q))).toEqual(['300円 → question:A：直接労務費300円 ｜ question:B：直接労務費300円 ｜ question:C：間接労務費300円'])
  })

  it('候補がいくつもあるときは、解説のその数字のまわりの言葉と近いものを先に出す', () => {
    const q: ExplainedQuestion = {
      type: 'journal',
      question: '仕入先に対する買掛金1,200円の支払いにあてるため、得意先に対する売掛金1,200円を譲渡した。',
      answer: { debit: [{ account: '買掛金', amount: 1200 }], credit: [{ account: '売掛金', amount: 1200 }] },
      explanation: '売掛金を貸方に1,200円記入して減らします。買掛金を借方に1,200円記入して減らします。',
    }
    expect(notes(annotateExplanation(q))).toEqual([
      '1,200円 → question:得意先に対する売掛金1,200円を譲渡した ｜ question:仕入先に対する買掛金1,200円の支払いにあてるため ｜ answer:貸方 売掛金 ｜ answer:借方 買掛金',
      '1,200円 → question:仕入先に対する買掛金1,200円の支払いにあてるため ｜ question:得意先に対する売掛金1,200円を譲渡した ｜ answer:借方 買掛金 ｜ answer:貸方 売掛金',
    ])
  })

  it('択一の問題は、問題文と式だけをたどる', () => {
    const q: ExplainedQuestion = { type: 'choice', question: '額面2,000円の手形を割り引いた。', answer: { choice: 'ア' }, explanation: '額面2,000円です。' }
    expect(notes(annotateExplanation(q))).toEqual(['2,000円 → question:額面2,000円の手形を割り引いた'])
  })
})
