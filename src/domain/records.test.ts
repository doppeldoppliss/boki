import { describe, expect, it } from 'vitest'
import { formatAmount, parseAmount } from './amount'
import { buildExport, mergeRecords, parseExport } from './records'
import { makeAttempt, makeCard } from './testing'

const flag = (questionId: string, flaggedAt: string) => ({ questionId, rev: 1, flaggedAt })

describe('書き出しと読み込み', () => {
  const records = {
    attempts: [makeAttempt('A', 'correct'), makeAttempt('B', 'unknown')],
    cards: [makeCard('A'), makeCard('B', { box: 5, mastered: true })],
    flags: [flag('A', '2026-12-09T03:00:00.000Z')],
  }

  it('書き出したものを JSON にして読み直すと、同じ記録に戻る', () => {
    const exported = buildExport(records, new Date('2026-12-10T00:00:00Z'))
    const parsed = parseExport(JSON.parse(JSON.stringify(exported)))
    expect(parsed).toEqual(exported)
  })

  it('別のファイルや壊れたファイルは、理由を返して受け付けない', () => {
    const good = buildExport(records, new Date())
    expect(typeof parseExport(null)).toBe('string')
    expect(typeof parseExport([])).toBe('string')
    expect(typeof parseExport({ ...good, app: 'other' })).toBe('string')
    expect(typeof parseExport({ ...good, formatVersion: 2 })).toBe('string')
    expect(typeof parseExport({ ...good, cards: 'x' })).toBe('string')
    expect(typeof parseExport({ ...good, attempts: [{ uid: 'x' }] })).toBe('string')
    expect(typeof parseExport({ ...good, cards: [{ ...makeCard('A'), box: 6 }] })).toBe('string')
    expect(typeof parseExport({ ...good, cards: [{ ...makeCard('A'), dueDay: '12/10' }] })).toBe('string')
  })
})

describe('mergeRecords', () => {
  it('解答の記録は、同じものを1つにまとめて両方残す', () => {
    const shared = makeAttempt('A', 'correct')
    const onlyLocal = makeAttempt('A', 'wrong')
    const onlyIncoming = makeAttempt('B', 'correct')
    const merged = mergeRecords(
      { attempts: [shared, onlyLocal], cards: [], flags: [] },
      { attempts: [shared, onlyIncoming], cards: [], flags: [] },
    )
    expect(merged.attempts.map((a) => a.uid).sort()).toEqual([shared.uid, onlyLocal.uid, onlyIncoming.uid].sort())
  })

  it('復習箱は、最後に解いた日時が新しいほうを採る', () => {
    const older = makeCard('A', { box: 2, lastAnsweredAt: '2026-12-08T00:00:00.000Z' })
    const newer = makeCard('A', { box: 1, lastAnsweredAt: '2026-12-09T00:00:00.000Z' })
    const other = makeCard('B')
    expect(mergeRecords({ attempts: [], cards: [older], flags: [] }, { attempts: [], cards: [newer, other], flags: [] }).cards).toEqual([newer, other])
    expect(mergeRecords({ attempts: [], cards: [newer], flags: [] }, { attempts: [], cards: [older], flags: [] }).cards).toEqual([newer])
  })

  it('疑義の印は、どちらかに付いていれば残す', () => {
    const merged = mergeRecords(
      { attempts: [], cards: [], flags: [flag('A', '2026-12-08T00:00:00.000Z')] },
      { attempts: [], cards: [], flags: [flag('A', '2026-12-09T00:00:00.000Z'), flag('B', '2026-12-09T00:00:00.000Z')] },
    )
    expect(merged.flags.map((f) => f.questionId).sort()).toEqual(['A', 'B'])
    expect(merged.flags.find((f) => f.questionId === 'A')?.flaggedAt).toBe('2026-12-09T00:00:00.000Z')
  })

  it('同じ記録を2回読み込んでも増えない', () => {
    const records = { attempts: [makeAttempt('A', 'correct')], cards: [makeCard('A')], flags: [flag('A', 'x')] }
    const once = mergeRecords(records, records)
    expect(mergeRecords(once, records)).toEqual(once)
    expect(once.attempts.length).toBe(1)
  })
})

describe('金額の表示と入力', () => {
  it('3桁区切りで表示する', () => {
    expect(formatAmount(1050000)).toBe('1,050,000')
    expect(formatAmount(600)).toBe('600')
    expect(formatAmount(0)).toBe('0')
  })
  it('カンマ・全角数字・単位まじりの入力を読む', () => {
    expect(parseAmount('1,050,000')).toBe(1050000)
    expect(parseAmount('１，２００円')).toBe(1200)
    expect(parseAmount(' 600 ')).toBe(600)
    expect(parseAmount('0')).toBe(0)
  })
  it('数字がなければ未入力', () => {
    expect(parseAmount('')).toBeNull()
    expect(parseAmount('円')).toBeNull()
  })
})
