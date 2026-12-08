import { describe, expect, it } from 'vitest'
import { pressCross, undoCross } from './journalEdit'

const L = (account: string | null, amount: number | null) => ({ account, amount })
const blank = L(null, null)

describe('pressCross（行の「×」）', () => {
  it('科目と金額の両方が入っていれば、金額だけを消す（行と科目は残す）', () => {
    const r = pressCross([L('現金', 600), L('売上', 400)], 0)
    expect(r.lines).toEqual([L('現金', null), L('売上', 400)])
    expect(r.undo).toEqual({ kind: 'amount', index: 0, line: L('現金', 600) })
  })

  it('科目だけ・金額だけ・空の行は、行ごと消す', () => {
    expect(pressCross([L('現金', null), L('売上', 400)], 0).lines).toEqual([L('売上', 400)])
    expect(pressCross([L(null, 600), L('売上', 400)], 0).lines).toEqual([L('売上', 400)])
    const r = pressCross([L('現金', 600), blank], 1)
    expect(r.lines).toEqual([L('現金', 600)])
    expect(r.undo).toBeNull()
  })

  it('その側に1行しかなければ、行ごと消すかわりに空の行にする', () => {
    expect(pressCross([L('現金', null)], 0).lines).toEqual([blank])
  })

  it('2回押すと行ごと消え、元に戻すと金額まで戻る', () => {
    const first = pressCross([L('現金', 600), L('売上', 400)], 0)
    const second = pressCross(first.lines, 0, first.undo)
    expect(second.lines).toEqual([L('売上', 400)])
    expect(second.undo).toEqual({ kind: 'remove', index: 0, line: L('現金', 600) })
    expect(undoCross(second.lines, second.undo!)).toEqual([L('現金', 600), L('売上', 400)])
  })

  it('金額を消したあと科目を選び直してから行ごと消したら、元に戻すのは選び直した科目の行', () => {
    const first = pressCross([L('現金', 600)], 0)
    const second = pressCross([L('当座預金', null)], 0, first.undo)
    expect(second.undo?.line).toEqual(L('当座預金', null))
  })
})

describe('undoCross（元に戻す）', () => {
  it('金額だけ消した行に、金額を戻す', () => {
    const r = pressCross([L('現金', 600)], 0)
    expect(undoCross(r.lines, r.undo!)).toEqual([L('現金', 600)])
  })

  it('消したあとに金額を入れ直していたら、上書きしない', () => {
    const r = pressCross([L('現金', 600)], 0)
    expect(undoCross([L('現金', 700)], r.undo!)).toEqual([L('現金', 700)])
  })

  it('行ごと消した行を、元の位置に戻す（1行だけ残った空の行は置きかえる）', () => {
    const r = pressCross([L('現金', null), L('売上', 400)], 0)
    expect(undoCross(r.lines, r.undo!)).toEqual([L('現金', null), L('売上', 400)])
    const only = pressCross([L(null, 600)], 0)
    expect(only.lines).toEqual([blank])
    expect(undoCross(only.lines, only.undo!)).toEqual([L(null, 600)])
  })
})
