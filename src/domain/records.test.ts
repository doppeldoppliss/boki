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

describe('模試・大問の記録（examAttempts）', () => {
  const exam = (uid: string, updatedAt: string) => ({
    uid,
    kind: 'drill' as const,
    targetId: 'S3-001',
    revs: { 'S3-001': 1 },
    attemptNo: 1,
    startedAt: '2026-12-10T00:00:00.000Z',
    updatedAt,
    elapsedMs: 60000,
    pauses: 0,
    responses: { 'S3-001-01': { type: 'numeric' as const, values: [{ value: 100 }] } },
  })

  it('書き出しファイルに任意で入り、ない古いファイルも読める。壊れていたら読まない', () => {
    const records = { attempts: [], cards: [], flags: [], examAttempts: [exam('e1', '2026-12-10T01:00:00.000Z')] }
    const parsed = parseExport(JSON.parse(JSON.stringify(buildExport(records, new Date()))))
    expect(typeof parsed !== 'string' && parsed.examAttempts).toEqual(records.examAttempts)

    const old = buildExport({ attempts: [], cards: [], flags: [] }, new Date())
    const parsedOld = parseExport(JSON.parse(JSON.stringify(old)))
    expect(typeof parsedOld !== 'string' && parsedOld.examAttempts).toBeUndefined()

    expect(typeof parseExport({ ...old, examAttempts: [{ uid: 'x' }] })).toBe('string')
  })

  it('大問ごとの時間と、画面の電卓を使ったかは任意で入り、形がおかしければ読まない', () => {
    const withExtra = { ...exam('e1', '2026-12-10T01:00:00.000Z'), partMs: { 'S3-001': 60000 }, usedCalculator: true }
    const parsed = parseExport(JSON.parse(JSON.stringify(buildExport({ attempts: [], cards: [], flags: [], examAttempts: [withExtra] }, new Date()))))
    expect(typeof parsed !== 'string' && parsed.examAttempts).toEqual([withExtra])
    const base = buildExport({ attempts: [], cards: [], flags: [] }, new Date())
    expect(typeof parseExport({ ...base, examAttempts: [{ ...withExtra, partMs: { 'S3-001': 'x' } }] })).toBe('string')
    expect(typeof parseExport({ ...base, examAttempts: [{ ...withExtra, usedCalculator: 'yes' }] })).toBe('string')
  })

  it('同じ uid は、最後に保存した日時が新しいほうを採る', () => {
    const older = exam('e1', '2026-12-10T01:00:00.000Z')
    const newer = { ...exam('e1', '2026-12-10T02:00:00.000Z'), finishedAt: '2026-12-10T02:00:00.000Z' }
    const other = exam('e2', '2026-12-10T01:00:00.000Z')
    const empty = { attempts: [], cards: [], flags: [] }
    expect(mergeRecords({ ...empty, examAttempts: [older] }, { ...empty, examAttempts: [newer, other] }).examAttempts).toEqual([newer, other])
    expect(mergeRecords({ ...empty, examAttempts: [newer] }, { ...empty, examAttempts: [older] }).examAttempts).toEqual([newer])
  })

  it('提出したものは、あとから保存し直された「途中」より優先する（どちらの向きで合わせても）', () => {
    const submitted = { ...exam('e1', '2026-12-10T01:00:00.000Z'), finishedAt: '2026-12-10T01:00:00.000Z' }
    const staleInProgress = exam('e1', '2026-12-10T01:05:00.000Z')
    const empty = { attempts: [], cards: [], flags: [] }
    expect(mergeRecords({ ...empty, examAttempts: [submitted] }, { ...empty, examAttempts: [staleInProgress] }).examAttempts).toEqual([submitted])
    expect(mergeRecords({ ...empty, examAttempts: [staleInProgress] }, { ...empty, examAttempts: [submitted] }).examAttempts).toEqual([submitted])
  })
})
