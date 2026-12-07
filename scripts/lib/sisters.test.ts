import { describe, expect, it } from 'vitest'
import { validateSisters, validateSistersAgainstBaseline } from './sisters'
import type { QuestionFile } from './validate'

const q = (id: string, topic = 'fixed-assets', field = 'commercial', status = 'verified') => ({ id, field, topic, status })
const files: QuestionFile[] = [
  {
    path: 'data/questions/commercial/fixed-assets.json',
    data: [q('C-FIXED-001'), q('C-FIXED-002'), q('C-FIXED-003'), q('C-FIXED-004', 'fixed-assets', 'commercial', 'retired')],
  },
  { path: 'data/questions/commercial/lease.json', data: [q('C-LEASE-001', 'lease')] },
  { path: 'data/questions/industrial/standard.json', data: [q('I-STD-001', 'standard', 'industrial')] },
]
const group = (id: string, questions: string[], point = '売却益と売却損') => ({ id, point, questions })
const messages = (issues: { level: string; message: string }[], level: string) =>
  issues.filter((i) => i.level === level).map((i) => i.message)

describe('姉妹問題の組のチェック', () => {
  it('正しい組なら何も出ない', () => {
    expect(validateSisters([group('SIS-001', ['C-FIXED-001', 'C-FIXED-002'])], files)).toEqual([])
    expect(validateSisters([], files)).toEqual([])
  })

  it('配列でなければエラー', () => {
    expect(messages(validateSisters({}, files), 'error')).toEqual(['中身が組の配列になっていない'])
  })

  it('id の形・重複、point、知らない項目をエラーにする', () => {
    const errors = messages(
      validateSisters(
        [
          group('S-1', ['C-FIXED-001', 'C-FIXED-002']),
          group('SIS-002', ['C-FIXED-003', 'C-LEASE-001'], ''),
          { ...group('SIS-002', ['I-STD-001', 'C-FIXED-001']), extra: 1 },
        ],
        files,
      ),
      'error',
    )
    expect(errors.some((m) => m.includes('id の形'))).toBe(true)
    expect(errors).toContain('組の id が重複している')
    expect(errors).toContain('point（何を比べる組か）がない')
    expect(errors).toContain('知らない項目「extra」がある')
  })

  it('問題が1つだけ・重複・見つからない問題はエラー', () => {
    const errors = messages(
      validateSisters([group('SIS-001', ['C-FIXED-001']), group('SIS-002', ['C-FIXED-002', 'C-FIXED-002', 'C-FIXED-999'])], files),
      'error',
    )
    expect(errors).toContain('組には問題が2つ以上いる')
    expect(errors).toContain('組の中で同じ問題IDが重複している')
    expect(errors.some((m) => m.includes('C-FIXED-999 が見つからない'))).toBe(true)
  })

  it('1つの問題が2つの組に入っているとエラー', () => {
    const errors = messages(
      validateSisters([group('SIS-001', ['C-FIXED-001', 'C-FIXED-002']), group('SIS-002', ['C-FIXED-002', 'C-FIXED-003'])], files),
      'error',
    )
    expect(errors).toEqual(['問題 C-FIXED-002 が SIS-001 にも入っている（1問は1つの組にだけ入れる）'])
  })

  it('分野をまたぐとエラー、論点をまたぐ・retired は警告', () => {
    const issues = validateSisters(
      [group('SIS-001', ['C-FIXED-001', 'I-STD-001']), group('SIS-002', ['C-FIXED-002', 'C-LEASE-001']), group('SIS-003', ['C-FIXED-003', 'C-FIXED-004'])],
      files,
    )
    expect(messages(issues, 'error')).toEqual(['組が商業簿記と工業簿記にまたがっている'])
    expect(messages(issues, 'warning')).toEqual([
      '組が複数の論点にまたがっている（意図したものか確認）',
      '組が複数の論点にまたがっている（意図したものか確認）',
      '問題 C-FIXED-004 は retired（組に残すか確認）',
    ])
  })
})

describe('姉妹の組を前回コミットと比べる', () => {
  const before = [group('SIS-001', ['C-FIXED-001', 'C-FIXED-002'])]

  it('組や問題を足すのは自由', () => {
    expect(validateSistersAgainstBaseline([group('SIS-001', ['C-FIXED-001', 'C-FIXED-002', 'C-FIXED-003']), group('SIS-002', ['C-LEASE-001', 'C-FIXED-004'])], before)).toEqual([])
  })

  it('組を消すとエラー', () => {
    expect(validateSistersAgainstBaseline([], before).map((i) => i.message)).toEqual(['姉妹の組が消えている（組は消さない）'])
  })

  it('組から問題を外すとエラー', () => {
    expect(validateSistersAgainstBaseline([group('SIS-001', ['C-FIXED-001', 'C-FIXED-003'])], before).map((i) => i.message)).toEqual([
      '組から問題が外れている（C-FIXED-002）。組から問題は外さない',
    ])
  })

  it('前回コミットにファイルがなければ比べない', () => {
    expect(validateSistersAgainstBaseline([], undefined)).toEqual([])
  })
})
