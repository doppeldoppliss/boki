import { describe, expect, it } from 'vitest'
import { numbersInText, validateAgainstBaseline, validateData } from './validate'
import type { Issue } from './validate'

const accounts = [
  { name: '現金', category: 'asset' },
  { name: '当座預金', category: 'asset' },
  { name: '売掛金', category: 'asset' },
  { name: '受取手形', category: 'asset', revision2027: 'removed2027' },
  { name: '未収入金', category: 'asset' },
  { name: '前払金', category: 'asset', aliases: ['前渡金'] },
  { name: '備品', category: 'asset' },
  { name: '備品減価償却累計額', category: 'contra-asset' },
  { name: '買掛金', category: 'liability' },
  { name: '売上', category: 'revenue' },
  { name: '固定資産売却損', category: 'expense' },
  { name: '固定資産売却益', category: 'revenue' },
  { name: '減価償却費', category: 'expense' },
  { name: '支払家賃', category: 'expense', revision2027: 'changed2027' },
  { name: '材料', category: 'cost' },
  { name: '材料副費', category: 'cost' },
  { name: '仕掛品', category: 'cost' },
  { name: '製造間接費', category: 'cost' },
  { name: '仕訳なし', category: 'other' },
]

const topics = [
  { id: 'fixed-assets', field: 'commercial', name: '固定資産', group: 'g', examSections: [1, 2] },
  { id: 'receivables', field: 'commercial', name: '手形', group: 'g', examSections: [1] },
  { id: 'materials', field: 'industrial', name: '材料費', group: 'g', examSections: [4] },
  { id: 'direct-cvp', field: 'industrial', name: 'CVP', group: 'g', examSections: [5] },
]

type Json = Record<string, unknown>

function journal(overrides: Json = {}): Json {
  return {
    id: 'C-FIXED-001',
    type: 'journal',
    field: 'commercial',
    topic: 'fixed-assets',
    examSection: [1],
    revision2027: null,
    status: 'draft',
    difficulty: 1,
    question:
      '備品（取得原価600,000円、減価償却累計額360,000円）を200,000円で売却し、代金は月末に受け取ることとした。',
    choices: [
      '備品',
      '備品減価償却累計額',
      '未収入金',
      '売掛金',
      '固定資産売却損',
      '固定資産売却益',
      '減価償却費',
      '現金',
    ],
    answer: {
      debit: [
        { account: '備品減価償却累計額', amount: 360000 },
        { account: '未収入金', amount: 200000 },
        { account: '固定資産売却損', amount: 40000 },
      ],
      credit: [{ account: '備品', amount: 600000 }],
    },
    explanation:
      '備品を貸方に600,000円、備品減価償却累計額を借方に360,000円記入します。帳簿価額は240,000円です。200,000円で売ったので差額40,000円が固定資産売却損です。代金は未収入金で処理します。',
    note: '期中売却は月割の減価償却費を先に計上する。',
    meta: { createdAt: '2026-12-02', updatedAt: '2026-12-02', rev: 1, author: 'claude' },
    ...overrides,
  }
}

function numeric(overrides: Json = {}): Json {
  return {
    id: 'I-CVP-001',
    type: 'numeric',
    field: 'industrial',
    topic: 'direct-cvp',
    examSection: [5],
    revision2027: null,
    status: 'draft',
    difficulty: 1,
    question:
      '販売単価は2,000円、1個あたりの変動費は1,200円、固定費は月800,000円である。損益分岐点の販売量を求めなさい。',
    choices: [],
    answer: {
      values: [
        { label: '損益分岐点の販売量', value: 1000, unit: '個', formula: '800000/(2000-1200)' },
      ],
    },
    explanation:
      '1個売ると800円が残ります。これを貢献利益といいます。固定費800,000円を800円で割ると1,000個です。',
    note: '売上高で問われたら貢献利益率で割る。',
    meta: { createdAt: '2026-12-02', updatedAt: '2026-12-02', rev: 1, author: 'claude' },
    ...overrides,
  }
}

function choice(overrides: Json = {}): Json {
  return {
    id: 'C-FIXED-002',
    type: 'choice',
    field: 'commercial',
    topic: 'fixed-assets',
    examSection: [1],
    revision2027: null,
    status: 'draft',
    difficulty: 1,
    question: '毎期同じ額の減価償却費を計上する方法はどれか。',
    choices: ['定額法', '定率法', '生産高比例法', '級数法'],
    answer: { choice: '定額法' },
    explanation: '定額法は毎期同じ額です。定率法は初めが多くなります。生産高比例法は利用量に比例します。',
    note: '定率法の償却率。',
    meta: { createdAt: '2026-12-02', updatedAt: '2026-12-02', rev: 1, author: 'claude' },
    ...overrides,
  }
}

const PATHS: Record<string, string> = {
  'fixed-assets': 'data/questions/commercial/fixed-assets.json',
  receivables: 'data/questions/commercial/receivables.json',
  materials: 'data/questions/industrial/materials.json',
  'direct-cvp': 'data/questions/industrial/direct-cvp.json',
}

/** 問題1問を、その論点のファイルに入れて検証する */
function check(question: Json): Issue[] {
  const path = PATHS[String(question.topic)] ?? 'data/questions/commercial/fixed-assets.json'
  return validateData({ accounts, topics, files: [{ path, data: [question] }] })
}

function errors(issues: Issue[]): string[] {
  return issues.filter((i) => i.level === 'error').map((i) => i.message)
}

function warnings(issues: Issue[]): string[] {
  return issues.filter((i) => i.level === 'warning').map((i) => i.message)
}

function expectError(question: Json, part: string): void {
  const found = errors(check(question))
  expect(found.some((m) => m.includes(part)), `「${part}」を含むエラー。実際：${found.join(' / ')}`).toBe(true)
}

function expectWarning(question: Json, part: string): void {
  const found = warnings(check(question))
  expect(found.some((m) => m.includes(part)), `「${part}」を含む警告。実際：${found.join(' / ')}`).toBe(true)
}

describe('正しい問題', () => {
  it('3形式とも、エラーも警告も出ない', () => {
    expect(check(journal())).toEqual([])
    expect(check(numeric())).toEqual([])
    expect(check(choice())).toEqual([])
  })
})

describe('共通項目', () => {
  it('必須項目が欠けているとエラー', () => {
    for (const k of ['type', 'field', 'status', 'difficulty', 'examSection', 'question', 'explanation', 'note', 'meta', 'topic', 'revision2027']) {
      const q = journal()
      delete q[k]
      expect(errors(check(q)).length, `${k} を消したとき`).toBeGreaterThan(0)
    }
  })

  it('知らない項目（打ち間違い）はエラー', () => {
    expectError(journal({ explaination: '…' }), '知らない項目「explaination」')
  })

  it('id の形・分野との対応', () => {
    expectError(journal({ id: 'FIXED-1' }), 'id の形')
    expectError(journal({ id: 'I-FIXED-001' }), 'C- で始める')
    expectError(numeric({ id: 'C-CVP-001' }), 'I- で始める')
  })

  it('id の重複はエラー', () => {
    const issues = validateData({
      accounts,
      topics,
      files: [{ path: PATHS['fixed-assets'] as string, data: [journal(), choice({ id: 'C-FIXED-001' })] }],
    })
    expect(errors(issues).some((m) => m.includes('重複'))).toBe(true)
  })

  it('論点がマスタにない・分野が違う・置き場所と違うとエラー', () => {
    expectError(journal({ topic: 'nothing' }), 'data/topics.json にない')
    expectError(journal({ topic: 'materials' }), 'industrial の論点')
    const issues = validateData({
      accounts,
      topics,
      files: [{ path: PATHS.receivables as string, data: [journal()] }],
    })
    expect(errors(issues).some((m) => m.includes('置き場所（receivables.json）'))).toBe(true)
  })

  it('status・difficulty・examSection・revision2027 の値', () => {
    expectError(journal({ status: 'done' }), 'status が正しくない')
    expectError(journal({ difficulty: 4 }), 'difficulty')
    expectError(journal({ examSection: [] }), 'examSection')
    expectError(journal({ examSection: [6] }), 'examSection')
    expectError(journal({ examSection: [1, 1] }), 'examSection')
    expectError(journal({ revision2027: 'removed' }), 'revision2027 が正しくない')
  })

  it('解説が3〜5文でなければ警告、note が空なら警告', () => {
    expectWarning(choice({ explanation: '定額法は毎期同じ額です。' }), '解説が1文')
    expectWarning(choice({ note: '' }), 'note')
  })
})

describe('meta', () => {
  const meta = (m: Json) => ({ meta: { createdAt: '2026-12-02', updatedAt: '2026-12-02', rev: 1, author: 'claude', ...m } })

  it('日付・rev・author の形', () => {
    expectError(journal(meta({ createdAt: '2026/12/02' })), 'createdAt')
    expectError(journal(meta({ updatedAt: '2026-02-30' })), 'updatedAt')
    expectError(journal(meta({ rev: 0 })), 'rev')
    expectError(journal(meta({ rev: 1.5 })), 'rev')
    expectError(journal(meta({ author: 'gpt' })), 'author')
    expectError(journal(meta({ verifiedby: 'x' })), '知らない項目「verifiedby」')
  })

  it('修正日が作成日より前、rev 1 なのに修正日が違う、はエラー', () => {
    expectError(journal(meta({ updatedAt: '2026-12-01' })), 'createdAt より前')
    expectError(journal(meta({ updatedAt: '2026-12-05' })), 'rev を +1')
    expect(check(journal(meta({ updatedAt: '2026-12-05', rev: 2 })))).toEqual([])
  })

  it('verified には検証者と検証日が要る', () => {
    expectError(journal({ status: 'verified' }), 'verifiedBy / verifiedAt がない')
    expect(
      check(journal({ status: 'verified', ...meta({ verifiedBy: 'claude-blind', verifiedAt: '2026-12-03' }) })),
    ).toEqual([])
  })

  it('修正のあとに検証されていない verified はエラー', () => {
    expectError(
      journal({
        status: 'verified',
        ...meta({ updatedAt: '2026-12-10', rev: 2, verifiedBy: 'claude-blind', verifiedAt: '2026-12-03' }),
      }),
      'あとに検証されていない',
    )
  })

  it('draft に検証情報が残っているとエラー', () => {
    expectError(journal(meta({ verifiedBy: 'claude-blind', verifiedAt: '2026-12-03' })), '残っている')
  })
})

describe('仕訳問題', () => {
  it('貸借が一致しないとエラー', () => {
    expectError(
      journal({
        answer: {
          debit: [
            { account: '備品減価償却累計額', amount: 360000 },
            { account: '未収入金', amount: 200000 },
            { account: '固定資産売却損', amount: 4000 },
          ],
          credit: [{ account: '備品', amount: 600000 }],
        },
      }),
      '貸借が一致しない',
    )
  })

  it('片側が空・金額が整数でない・0以下はエラー', () => {
    const base = journal().answer as { debit: unknown[]; credit: unknown[] }
    expectError(journal({ answer: { debit: base.debit, credit: [] } }), '貸方が空')
    expectError(journal({ answer: { debit: base.debit, credit: [{ account: '備品', amount: 600000.5 }] } }), '正の整数でない')
    expectError(journal({ answer: { debit: base.debit, credit: [{ account: '備品', amount: '600000' }] } }), 'そろっていない')
    expectError(
      journal({ answer: { debit: [...base.debit, { account: '現金', amount: 0 }], credit: base.credit } }),
      '正の整数でない',
    )
  })

  it('マスタにない科目はエラー（正解でもダミーでも）', () => {
    const q = journal()
    const choices = [...(q.choices as string[])]
    choices[7] = '現金預金'
    expectError(journal({ choices }), '「現金預金」が勘定科目マスタ')
  })

  it('別名を使うと、正式な科目名を示してエラー', () => {
    const choices = [...(journal().choices as string[])]
    choices[7] = '前渡金'
    expectError(journal({ choices }), '正式な科目名「前払金」')
  })

  it('正解の科目が choices にないとエラー', () => {
    const choices = (journal().choices as string[]).map((c) => (c === '未収入金' ? '当座預金' : c))
    expectError(journal({ choices }), '正解の科目「未収入金」が choices にない')
  })

  it('choices の数は商業8・工業6、重複はエラー', () => {
    const choices = journal().choices as string[]
    expectError(journal({ choices: choices.slice(0, 6) }), 'choices が6個')
    expectError(journal({ choices: [...choices.slice(0, 7), '備品'] }), '同じ科目が2回')
    const industrial = journal({
      id: 'I-MAT-001',
      field: 'industrial',
      topic: 'materials',
      examSection: [4],
      question: '素材を掛けで購入した。購入代価は1,000,000円、材料副費の予定配賦額は50,000円である。',
      choices: ['材料', '買掛金', '材料副費', '仕掛品', '製造間接費', '現金'],
      answer: {
        debit: [{ account: '材料', amount: 1050000 }],
        credit: [
          { account: '買掛金', amount: 1000000 },
          { account: '材料副費', amount: 50000 },
        ],
      },
      explanation: '材料は1,050,000円です。買掛金は1,000,000円です。材料副費は50,000円です。',
    })
    expect(check(industrial)).toEqual([])
    expectError({ ...industrial, choices: [...(industrial.choices as string[]), '売上', '売掛金'] }, 'choices が8個')
  })

  it('同じ側に同じ科目が2回あるとエラー', () => {
    expectError(
      journal({
        answer: {
          debit: [
            { account: '備品減価償却累計額', amount: 360000 },
            { account: '未収入金', amount: 100000 },
            { account: '未収入金', amount: 100000 },
            { account: '固定資産売却損', amount: 40000 },
          ],
          credit: [{ account: '備品', amount: 600000 }],
        },
      }),
      '「未収入金」が2回',
    )
  })

  it('同じ科目が借方と貸方の両方にあるのは認める（売上原価の算定、固定資産の買換えなど）', () => {
    const issues = check(
      journal({
        answer: {
          debit: [
            { account: '備品減価償却累計額', amount: 360000 },
            { account: '未収入金', amount: 200000 },
            { account: '固定資産売却損', amount: 40000 },
            { account: '備品', amount: 600000 },
          ],
          credit: [{ account: '備品', amount: 1200000 }],
        },
      }),
    )
    expect(errors(issues)).toEqual([])
    expect(warnings(issues).some((m) => m.includes('両方'))).toBe(false)
  })

  it('正解の金額や科目が解説に出てこないと警告（正解と解説の食い違い）', () => {
    expectWarning(
      journal({
        answer: {
          debit: [
            { account: '備品減価償却累計額', amount: 360000 },
            { account: '未収入金', amount: 200000 },
            { account: '固定資産売却損', amount: 45000 },
          ],
          credit: [{ account: '備品', amount: 605000 }],
        },
      }),
      '正解の数字 45,000',
    )
    expectWarning(
      journal({
        explanation:
          '備品を貸方に600,000円、備品減価償却累計額を借方に360,000円記入します。帳簿価額は240,000円です。200,000円で売ったので差額40,000円が固定資産売却損です。',
      }),
      '正解の科目「未収入金」が解説に出てこない',
    )
  })

  it('5行以上は警告', () => {
    expectWarning(
      journal({
        answer: {
          debit: [
            { account: '備品減価償却累計額', amount: 360000 },
            { account: '未収入金', amount: 100000 },
            { account: '現金', amount: 50000 },
            { account: '売掛金', amount: 50000 },
            { account: '固定資産売却損', amount: 40000 },
          ],
          credit: [{ account: '備品', amount: 600000 }],
        },
      }),
      '借方が5行',
    )
  })
})

describe('数値問題', () => {
  const values = (v: Json) => ({ answer: { values: [{ label: '損益分岐点の販売量', value: 1000, unit: '個', formula: '800000/(2000-1200)', ...v }] } })

  it('formula の計算結果と value が違うとエラー', () => {
    expectError(numeric(values({ value: 1100 })), 'formula の計算結果（1000）と違う')
    expectError(numeric(values({ formula: '800000/(2000-1300)' })), '割り切れない')
  })

  it('formula が計算できないとエラー', () => {
    expectError(numeric(values({ formula: '800,000/(2000-1200)' })), '計算できない')
    expectError(numeric(values({ formula: '800000/(2000-2000)' })), '0で割っている')
  })

  it('formula の数字が問題文にないと警告（写し間違い）', () => {
    expectWarning(numeric(values({ formula: '880000/(2000-1120)' })), '数字 880000 が問題文に出てこない')
  })

  it('formula の ％ は割合として、12以下の整数は月数などとして認める', () => {
    const q = numeric({
      question: '取得原価1,200,000円の備品を、残存価額は取得原価の10％、耐用年数5年の定額法で償却する。半年分の減価償却費を求めなさい。',
      answer: { values: [{ label: '減価償却費', value: 108000, unit: '円', formula: '1200000*(1-0.1)/5*6/12' }] },
      explanation: '1年分は216,000円です。半年分はその半分です。答えは108,000円です。',
    })
    expect(check(q)).toEqual([])
  })

  it('value は0以上の整数、label は重複なし、direction は決まった値', () => {
    expectError(numeric(values({ value: -1000, formula: undefined })), '0以上の整数でない')
    expectError(numeric(values({ value: 1000.5, formula: undefined })), '0以上の整数でない')
    expectError(numeric(values({ direction: '有利' })), 'direction が正しくない')
    expectError(
      numeric({
        answer: {
          values: [
            { label: '販売量', value: 1000 },
            { label: '販売量', value: 1000 },
          ],
        },
      }),
      '重複',
    )
  })

  it('choices は空、values は1つ以上', () => {
    expectError(numeric({ choices: ['a'] }), '空配列')
    expectError(numeric({ answer: { values: [] } }), 'answer.values がない')
  })
})

describe('択一問題', () => {
  it('正解が choices にない・選択肢が1つ・重複はエラー', () => {
    expectError(choice({ answer: { choice: '定額法　' } }), 'どれとも一致しない')
    expectError(choice({ choices: ['定額法'] }), '2つ以上')
    expectError(choice({ choices: ['定額法', '定額法', '定率法'] }), '同じ選択肢が2回')
  })
})

describe('2027年改定ラベル', () => {
  const noteQuestion = (overrides: Json = {}): Json =>
    journal({
      id: 'C-RECV-001',
      topic: 'receivables',
      question: '商品100,000円を売り上げ、代金は得意先振出の約束手形で受け取った。',
      choices: ['受取手形', '売掛金', '売上', '現金', '当座預金', '買掛金', '未収入金', '備品'],
      answer: {
        debit: [{ account: '受取手形', amount: 100000 }],
        credit: [{ account: '売上', amount: 100000 }],
      },
      explanation: '手形を受け取ったので受取手形です。金額は100,000円です。貸方は売上です。',
      revision2027: 'removed2027',
      ...overrides,
    })

  it('正しくラベルが付いていれば何も出ない', () => {
    expect(check(noteQuestion())).toEqual([])
  })

  it('正解に廃止・変更される科目があるのにラベルがないとエラー', () => {
    expectError(noteQuestion({ revision2027: null }), '"removed2027" にする')
    expectError(noteQuestion({ revision2027: 'changed2027' }), '"removed2027" にする')
  })

  it('問題文に手形・小切手・リースなどがあるのにラベルがないと警告', () => {
    expectWarning(
      journal({ question: '備品（取得原価600,000円、減価償却累計額360,000円）を200,000円で売却し、代金は小切手で受け取る約束をした。' }),
      '「小切手」',
    )
    expectWarning(choice({ question: 'リース取引の処理として正しいものはどれか。' }), '「リース」')
    expectWarning(choice({ choices: ['定額法', '定率法', '生産高比例法', '手形の割引'] }), '「手形」')
  })

  it('家賃・地代は商業簿記だけ警告する', () => {
    expectWarning(choice({ question: '店舗の家賃を支払ったときの処理はどれか。' }), '「家賃」')
    expect(warnings(check(numeric({ note: '工場の家賃は固定費。' })))).toEqual([])
  })

  it('理由が見当たらないラベルは警告', () => {
    expectWarning(journal({ revision2027: 'changed2027' }), '理由になる科目や言葉が見当たらない')
  })
})

describe('マスタ', () => {
  it('勘定科目の重複・区分の誤りはエラー', () => {
    const issues = validateData({
      accounts: [...accounts, { name: '現金', category: 'asset' }, { name: '謎', category: 'unknown' }],
      topics,
      files: [],
    })
    expect(errors(issues).some((m) => m.includes('「現金」が重複'))).toBe(true)
    expect(errors(issues).some((m) => m.includes('category'))).toBe(true)
  })

  it('別名が他の科目名と重なるとエラー', () => {
    const issues = validateData({
      accounts: [{ name: '前払金', category: 'asset', aliases: ['売掛金'] }, { name: '売掛金', category: 'asset' }],
      topics,
      files: [],
    })
    expect(errors(issues).length).toBeGreaterThan(0)
  })

  it('論点の重複はエラー', () => {
    const issues = validateData({ accounts, topics: [...topics, topics[0]], files: [] })
    expect(errors(issues).some((m) => m.includes('重複'))).toBe(true)
  })
})

describe('ファイル', () => {
  it('置き場所が決まりと違う・配列でないとエラー', () => {
    expect(
      errors(validateData({ accounts, topics, files: [{ path: 'data/questions/fixed.json', data: [] }] })).length,
    ).toBe(1)
    expect(
      errors(validateData({ accounts, topics, files: [{ path: PATHS['fixed-assets'] as string, data: {} }] })).length,
    ).toBe(1)
  })

  it('IDの略号が論点の中でそろっていないと警告', () => {
    const issues = validateData({
      accounts,
      topics,
      files: [{ path: PATHS['fixed-assets'] as string, data: [journal(), choice({ id: 'C-ASSET-002' })] }],
    })
    expect(warnings(issues).some((m) => m.includes('略号がそろっていない'))).toBe(true)
  })
})

describe('もとの資料が同じ問いのグループ（groupId / context）', () => {
  const inGroup = (questions: Json[]) =>
    validateData({ accounts, topics, files: [{ path: PATHS['fixed-assets'] as string, data: questions }] })
  const group = { groupId: 'G-FIXED-001', context: '［資料］備品の取得原価は600,000円である。' }

  it('同じ groupId で資料が同じなら何も出ない', () => {
    expect(inGroup([journal(group), choice(group)])).toEqual([])
  })

  it('資料は、その問いに関わる所だけにしてよい（問いごとにちがっても、なくても何も出ない。6章93）', () => {
    expect(inGroup([journal(group), choice({ ...group, context: '［資料］別の行だけ。' })])).toEqual([])
    expect(inGroup([journal(group), choice({ groupId: group.groupId })])).toEqual([])
  })

  it('資料が空の文字ならエラー', () => {
    const issues = inGroup([journal(group), choice({ ...group, context: '' })])
    expect(errors(issues).some((m) => m.includes('context が空'))).toBe(true)
  })

  it('別の論点にまたがるとエラー', () => {
    const issues = validateData({
      accounts,
      topics,
      files: [
        { path: PATHS['fixed-assets'] as string, data: [journal(group)] },
        { path: PATHS['direct-cvp'] as string, data: [numeric(group)] },
      ],
    })
    expect(errors(issues).some((m) => m.includes('複数の論点にまたがっている'))).toBe(true)
  })

  it('1問しかないグループは警告', () => {
    expect(warnings(inGroup([journal(group)])).some((m) => m.includes('1問しかない'))).toBe(true)
  })

  it('ほかの問いや順番に触れる言い方は警告（同じ資料の問いはばらばらに出る）', () => {
    const issues = inGroup([journal(group), choice({ ...group, note: '残りの金額は次の問いで求める。' })])
    expect(warnings(issues).some((m) => m.includes('補足に「次の問い」'))).toBe(true)
    const solo = validateData({
      accounts,
      topics,
      files: [{ path: PATHS['fixed-assets'] as string, data: [journal({ note: '先ほどの取引と同じ。' })] }],
    })
    expect(warnings(solo).some((m) => m.includes('先ほど'))).toBe(false)
  })
})

describe('numbersInText', () => {
  it('カンマ区切り・全角数字・％を読む', () => {
    const found = numbersInText('取得原価１，２００，０００円、年利率3.5％、1,450時間')
    expect(found.has('1200000/1')).toBe(true)
    expect(found.has('7/2')).toBe(true) // 3.5
    expect(found.has('7/200')).toBe(true) // 3.5％ = 0.035
    expect(found.has('1450/1')).toBe(true)
  })
})

describe('validateAgainstBaseline（前回コミットとの比較）', () => {
  const file = (questions: Json[]) => [{ path: PATHS['fixed-assets'] as string, data: questions }]
  const verified = (overrides: Json = {}, meta: Json = {}): Json =>
    journal({
      status: 'verified',
      meta: {
        createdAt: '2026-12-02',
        updatedAt: '2026-12-02',
        rev: 1,
        author: 'claude',
        verifiedBy: 'claude-blind',
        verifiedAt: '2026-12-03',
        ...meta,
      },
      ...overrides,
    })

  it('変更がなければ何も出ない', () => {
    expect(validateAgainstBaseline(file([verified()]), file([verified()]))).toEqual([])
  })

  it('draft は自由に直せる・消せる', () => {
    expect(validateAgainstBaseline(file([journal({ question: '直した' })]), file([journal()]))).toEqual([])
    expect(validateAgainstBaseline(file([]), file([journal()]))).toEqual([])
  })

  it('draft を verified にするだけなら問題なし', () => {
    expect(validateAgainstBaseline(file([verified()]), file([journal()]))).toEqual([])
  })

  it('出題済みの問題の中身を rev を上げずに変えるとエラー', () => {
    const issues = validateAgainstBaseline(file([verified({ question: 'こっそり直した' })]), file([verified()]))
    expect(errors(issues).some((m) => m.includes('meta.rev が上がっていない'))).toBe(true)
  })

  it('解説・補足だけの直しは、rev を上げず verified のままでよい', () => {
    const after = verified({ explanation: '読みやすく直した解説です。', note: '直した補足' })
    expect(validateAgainstBaseline(file([after]), file([verified()]))).toEqual([])
  })

  it('解説と一緒に選択肢や正解を変えたら、rev を上げないとエラー', () => {
    const after = verified({ explanation: '直した解説です。', choices: ['備品', '現金', '未払金'] })
    const issues = validateAgainstBaseline(file([after]), file([verified()]))
    expect(errors(issues).some((m) => m.includes('meta.rev が上がっていない'))).toBe(true)
  })

  it('rev を上げていれば変えてよい', () => {
    const after = verified({ question: '直した', status: 'draft' }, { rev: 2, updatedAt: '2026-12-10' })
    expect(validateAgainstBaseline(file([after]), file([verified()]))).toEqual([])
  })

  it('出題済みの問題を消すとエラー、rev を下げるとエラー', () => {
    expect(errors(validateAgainstBaseline(file([]), file([verified()])))[0]).toContain('消えている')
    expect(
      errors(validateAgainstBaseline(file([verified()]), file([verified({}, { rev: 3 })])))[0],
    ).toContain('下がっている')
  })
})

// ---- 大問セット・模試 ----

const setTopics = [
  ...topics,
  { id: 'closing', field: 'commercial', name: '決算整理', group: 'g', examSections: [3] },
]

function bsSet(overrides: Json = {}): Json {
  return {
    id: 'S3-001',
    part: '3',
    title: '貸借対照表の作成',
    revision2027: null,
    status: 'draft',
    meta: { createdAt: '2026-12-07', updatedAt: '2026-12-07', rev: 1, author: 'claude' },
    instructions: '次の資料にもとづいて、貸借対照表を完成させなさい。',
    materials: [
      {
        kind: 'trialBalance',
        title: '決算整理前残高試算表',
        rows: [
          { account: '現金', debit: 300000 },
          { account: '売掛金', debit: 500000 },
          { account: '備品', debit: 1000000 },
          { account: '備品減価償却累計額', credit: 400000 },
          { account: '買掛金', credit: 200000 },
          { account: '売上', credit: 1200000 },
        ],
      },
      { kind: 'list', title: '決算整理事項', items: ['備品は定額法（耐用年数5年、残存価額ゼロ）で減価償却する。'] },
    ],
    sheet: {
      title: '貸借対照表',
      rows: [
        { heading: '資産の部' },
        { label: '現金', fixed: 300000 },
        { label: '売掛金', blank: 'S3-001-01#0', accounts: ['売掛金'] },
        { label: '備品', fixed: 1000000 },
        { label: '減価償却累計額', blank: 'S3-001-01#1', minus: true, accounts: ['備品減価償却累計額'] },
      ],
    },
    questions: [
      {
        id: 'S3-001-01',
        type: 'numeric',
        field: 'commercial',
        topic: 'closing',
        examSection: [3],
        revision2027: null,
        difficulty: 2,
        question: '貸借対照表の売掛金と減価償却累計額を求めなさい。',
        choices: [],
        answer: {
          values: [
            { label: '売掛金', value: 500000 },
            { label: '減価償却累計額', value: 600000, formula: '400000+1000000/5' },
          ],
        },
        explanation: '売掛金は500,000円のままです。減価償却費は1,000,000円÷5年＝200,000円なので、累計額は600,000円です。',
        note: '',
      },
    ],
    workings: [
      {
        title: '減価償却',
        entry: {
          debit: [{ account: '減価償却費', amount: 200000 }],
          credit: [{ account: '備品減価償却累計額', amount: 200000 }],
        },
      },
    ],
    explanation: '試算表に整理仕訳を加えて、残高を答えます。',
    ...overrides,
  }
}

function setInput(sets: { path?: string; data: unknown }[], mocks: { path: string; data: unknown }[] = []) {
  return {
    accounts,
    topics: setTopics,
    files: [],
    sets: sets.map((s) => ({ path: s.path ?? 'data/sets/drill/S3-001.json', data: s.data })),
    mocks,
  }
}

const setErrors = (issues: Issue[]) => issues.filter((i) => i.level === 'error').map((i) => i.message)

describe('大問セット', () => {
  it('正しいセットはエラーなし（第3問20点を2欄で割ると1欄10点）', () => {
    expect(setErrors(validateData(setInput([{ data: bsSet() }])))).toEqual([])
  })

  it('試算表の貸借が合わないとエラー', () => {
    const set = bsSet()
    ;((set.materials as Json[])[0] as { rows: Json[] }).rows[0] = { account: '現金', debit: 300001 }
    expect(setErrors(validateData(setInput([{ data: set }])))).toContainEqual(expect.stringContaining('試算表の貸借が一致しない'))
  })

  it('正解が、試算表＋整理仕訳から計算した金額と違うとエラー', () => {
    const set = bsSet({
      workings: [
        {
          title: '減価償却',
          entry: {
            debit: [{ account: '減価償却費', amount: 100000 }],
            credit: [{ account: '備品減価償却累計額', amount: 100000 }],
          },
        },
      ],
    })
    expect(setErrors(validateData(setInput([{ data: set }])))).toContainEqual(
      expect.stringContaining('試算表＋workings から計算した 500,000'),
    )
  })

  it('空欄が中の問いの値を指していないとエラー', () => {
    const set = bsSet()
    ;((set.sheet as { rows: Json[] }).rows[2] as Json).blank = 'S3-001-01#5'
    expect(setErrors(validateData(setInput([{ data: set }])))).toContainEqual(expect.stringContaining('blank'))
  })

  it('中の問いの id は連番、status・meta は書かない', () => {
    const set = bsSet()
    const q = (set.questions as Json[])[0] as Json
    q.id = 'S3-001-02'
    q.status = 'draft'
    const errors = setErrors(validateData(setInput([{ data: set }])))
    expect(errors).toContainEqual(expect.stringContaining('「S3-001-01」にする'))
    expect(errors).toContainEqual(expect.stringContaining('使えない項目「status」'))
  })

  it('欄の数が配点を割り切らないとエラー。第1問は仕訳5問', () => {
    const set = bsSet()
    const q = (set.questions as Json[])[0] as { answer: { values: Json[] } }
    q.answer.values.push({ label: '現金', value: 300000 })
    expect(setErrors(validateData(setInput([{ data: set }])))).toContainEqual(expect.stringContaining('割り切らない'))

    const s1 = bsSet({ id: 'S1-001', part: '1', sheet: undefined, workings: undefined })
    const errors = setErrors(validateData(setInput([{ path: 'data/sets/drill/S1-001.json', data: s1 }])))
    expect(errors).toContainEqual(expect.stringContaining('仕訳問題を5問にする'))
  })

  it('番号が101以上のセットは模試用の置き場所に置く', () => {
    const set = bsSet({ id: 'S3-101' })
    for (const q of set.questions as Json[]) q.id = 'S3-101-01'
    ;((set.sheet as { rows: Json[] }).rows[2] as Json).blank = 'S3-101-01#0'
    ;((set.sheet as { rows: Json[] }).rows[4] as Json).blank = 'S3-101-01#1'
    const errors = setErrors(validateData(setInput([{ path: 'data/sets/drill/S3-101.json', data: set }])))
    expect(errors).toContainEqual(expect.stringContaining('模試用（data/sets/mock/）'))
  })

  it('中の問いに removed2027 があれば、セットのラベルも removed2027', () => {
    const set = bsSet()
    ;((set.questions as Json[])[0] as Json).revision2027 = 'removed2027'
    expect(setErrors(validateData(setInput([{ data: set }])))).toContainEqual(
      expect.stringContaining('いちばん強いもの（removed2027）'),
    )
  })
})

describe('模試', () => {
  it('6つの大問セットを本試験の順に、模試用のセットだけで組む', () => {
    const set = bsSet()
    const mock = { id: 'MOCK-01', title: '模試 第1回', minutes: 90, sets: ['S3-001', 'S3-001', 'S9-001', 'S3-001', 'S3-001', 'S3-001'] }
    const errors = setErrors(validateData(setInput([{ data: set }], [{ path: 'data/mocks/MOCK-01.json', data: mock }])))
    expect(errors).toContainEqual(expect.stringContaining('1 番目は第1問のセット'))
    expect(errors).toContainEqual(expect.stringContaining('練習用のセット'))
    expect(errors).toContainEqual(expect.stringContaining('3 番目（S9-001）の大問セットがない'))
  })
})

describe('大問セットの前回コミットとの比較', () => {
  it('verified のセットの答えを rev を上げずに変えるとエラー。解説だけならよい', async () => {
    const { validateSetsAgainstBaseline } = await import('./validate')
    const before = bsSet({ status: 'verified' })
    const explained = bsSet({ status: 'verified', explanation: '直した解説' })
    const path = 'data/sets/drill/S3-001.json'
    expect(validateSetsAgainstBaseline([{ path, data: explained }], [{ path, data: before }])).toEqual([])
    const changed = bsSet({ status: 'verified', title: '別の題' })
    expect(validateSetsAgainstBaseline([{ path, data: changed }], [{ path, data: before }])).toHaveLength(1)
  })
})

describe('「仕訳なし」（docs/plan.md 6章58）', () => {
  const INSTRUCTION = '仕訳が不要なときは、借方の勘定科目で「仕訳なし」を選び、金額は入れないこと。'
  const choicesWithNone = ['仕訳なし', '備品', '備品減価償却累計額', '未収入金', '売掛金', '固定資産売却損', '固定資産売却益', '現金']
  const noEntry = (overrides: Json = {}): Json =>
    journal({
      question: `備品600,000円の購入を決め、注文書を送った。代金は月末に支払う。${INSTRUCTION}`,
      choices: choicesWithNone,
      answer: { debit: [], credit: [] },
      explanation: '注文しただけでは、まだ備品は届いていません。代金の支払いもまだです。したがって仕訳なしです。',
      ...overrides,
    })

  it('正解が「仕訳なし」（借方・貸方とも空）で、choices に「仕訳なし」と問題文に使い方があれば正しい', () => {
    expect(errors(check(noEntry()))).toEqual([])
  })

  it('choices に「仕訳なし」がないのに正解が空ならエラー', () => {
    expectError(noEntry({ choices: choicesWithNone.map((c) => (c === '仕訳なし' ? '減価償却費' : c)), question: '備品600,000円の購入を決めた。' }), '正解の借方・貸方が空')
  })

  it('choices に「仕訳なし」があるのに、問題文に使い方がなければエラー', () => {
    expectError(noEntry({ question: '備品600,000円の購入を決め、注文書を送った。' }), '問題文に「仕訳が不要なときは')
  })

  it('問題文に使い方があるのに、choices に「仕訳なし」がなければエラー', () => {
    expectError(journal({ question: `${String(journal().question)}${INSTRUCTION}` }), 'choices に「仕訳なし」がない')
  })

  it('正解の行に「仕訳なし」を書いたらエラー', () => {
    expectError(noEntry({ answer: { debit: [{ account: '仕訳なし', amount: 1000 }], credit: [{ account: '現金', amount: 1000 }] } }), '正解の行に「仕訳なし」は書かない')
  })

  it('正解が「仕訳なし」なのに、解説に「仕訳なし」が出てこなければ警告', () => {
    expectWarning(noEntry({ explanation: '注文しただけです。備品は届いていません。代金も払っていません。' }), '解説に「仕訳なし」が出てこない')
  })

  it('ひっかけ（正解は仕訳）にも「仕訳なし」を入れられる', () => {
    expect(errors(check(journal({ question: `${String(journal().question)}${INSTRUCTION}`, choices: choicesWithNone })))).toEqual([])
  })

  it('択一で正解が「仕訳なし」なら、仕訳問題で作るよう警告', () => {
    expectWarning(choice({ choices: ['仕訳なし', '（借）備品 600／（貸）未払金 600'], answer: { choice: '仕訳なし' } }), '仕訳問題で作る')
  })
})
