import { describe, expect, it } from 'vitest'
import { isPacked, packText, unpackText } from './packed'

describe('記録ファイルの圧縮（docs/plan.md 6章63）', () => {
  it('圧縮して戻すと、もとの文字になる（日本語も）', async () => {
    const text = JSON.stringify({ format: 'boki2-records', memo: '借方・貸方', list: Array.from({ length: 50 }, (_, i) => ({ id: `C-FIXED-${i}`, result: 'correct' })) })
    const packed = await packText(text)
    expect(isPacked(packed)).toBe(true)
    expect(await unpackText(packed)).toBe(text)
  })

  it('圧縮していないファイルは、そのまま返す（前の版が送ったファイルも読める）', async () => {
    const plain = '{"format":"boki2-records","attempts":[]}'
    expect(isPacked(plain)).toBe(false)
    expect(await unpackText(plain)).toBe(plain)
    expect(await unpackText('')).toBe('')
  })

  it('似た行のくり返し（解答の記録）は、もとの3割より小さくなる', async () => {
    const attempts = Array.from({ length: 2000 }, (_, i) => ({
      uid: `a-${i}-${(i * 7919) % 1000}`,
      questionId: `C-FIXED-${String(i % 300).padStart(3, '0')}`,
      rev: 1,
      result: i % 4 === 0 ? 'wrong' : 'correct',
      answeredAt: new Date(Date.UTC(2026, 11, 12, 0, 0, i)).toISOString(),
      day: '2026-12-12',
    }))
    const text = JSON.stringify({ attempts })
    const packed = await packText(text)
    expect(packed.length).toBeLessThan(text.length * 0.3)
    expect(await unpackText(packed)).toBe(text)
  })

  it('大きいファイル（数MB）も戻せる', async () => {
    const text = JSON.stringify(Array.from({ length: 60000 }, (_, i) => `row-${i}-${(i * 2654435761) % 4294967296}`))
    expect(text.length).toBeGreaterThan(1_000_000)
    expect(await unpackText(await packText(text))).toBe(text)
  })

  it('壊れた圧縮ファイルは例外にする（だまって空の記録にしない）', async () => {
    await expect(unpackText('{"packed":"gzip-base64","data":"AAAA"}')).rejects.toThrow()
    await expect(unpackText('{"packed":"gzip-base64"}')).rejects.toThrow()
  })
})
