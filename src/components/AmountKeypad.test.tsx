// @vitest-environment jsdom
// スマホの金額のキーの動きを固定するテスト（docs/plan.md 6章87）。作りを整理しても、ここに書いた使い勝手が変わらないことを確かめる。
// 指の知らせ（ポインター）・物の位置・文字の幅は、土台（testing/amountHarness.tsx）で決めた数でまねている。
// iPhone そのものの動き（指の当たり方、フォーカスが外れる順番のくせ）は、ここでは確かめられない
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadKeypadMisses, clearKeypadMisses } from '../storage/keypadLog'
import {
  FIELD,
  PANEL_TOP,
  fieldX,
  fingerDown,
  fingerMove,
  fingerUp,
  installLayout,
  keyPoint,
  panel,
  panelText,
  panelValue,
  renderNumeric,
  renderSingle,
  setDevice,
  tapField,
  tapKey,
  wait,
} from './testing/amountHarness'

// キーは、読み込んだときに「少しごとに見直す」処理を仕掛けるので、時計は読み込みより前に止めておく
vi.hoisted(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] })
})

const asks2 = [
  { label: '来月の営業利益', value: 2400, unit: '円' },
  { label: '増加率', value: 20, unit: '％' },
]

/** 欄の中に引いたカーソルの線（右からの位置。出ていなければ null） */
const fieldCaret = (input: HTMLInputElement) => (input.style.backgroundImage === '' ? null : input.style.backgroundPosition)

beforeAll(() => installLayout())
beforeEach(() => {
  setDevice('phone')
  clearKeypadMisses()
  // 前のテストで触った所の覚え・打った時刻が、次のテストに効かないようにする
  wait(2000)
})
afterEach(() => {
  cleanup()
  wait(50)
})

describe('スマホ：キーが出る・閉じる（docs/plan.md 6章59・65・69）', () => {
  it('欄を押すとキーが出る。欄は端末のキーボードを出さない形になる', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    expect(field.readOnly).toBe(true)
    expect(field.inputMode).toBe('none')
    expect(field.dataset.keypad).toBe('')
    expect(panel()).toBeNull()
    // キーで打てる欄があるあいだは、下に余白を付けておく
    expect(document.body.style.paddingBottom).toBe('22rem')
    tapField(field)
    expect(panel()).not.toBeNull()
    expect(panelText()).toContain('来月の営業利益')
    expect(panelText()).toContain('＋−×÷ で式も打てます')
    expect(document.documentElement.dataset.keypadOpen).toBe('')
  })

  it('PCのように欄へ自動でカーソルを置かない（キーが勝手に出ない）', () => {
    renderNumeric({ asks: asks2, autoFocus: true })
    expect(document.activeElement).toBe(document.body)
    expect(panel()).toBeNull()
  })

  it('「閉じる」で閉じる。もう一度欄を押すと出る', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    wait(10)
    expect(panel()).toBeNull()
    expect(document.documentElement.dataset.keypadOpen).toBeUndefined()
    tapField(field)
    expect(panel()).not.toBeNull()
  })

  it('欄から欄へ移っても、キーは出たまま。打つ欄が替わる', () => {
    const view = renderNumeric({ asks: asks2 })
    tapField(view.field('来月の営業利益'))
    tapKey('5')
    tapField(view.field('増加率'))
    expect(panel()).not.toBeNull()
    expect(panelText()).toContain('増加率')
    tapKey('2')
    expect(view.values()).toEqual([5, 2])
  })

  it('ほかのボタンへ移ると閉じる。欄が消えても閉じる', () => {
    const view = renderNumeric({ asks: asks2 })
    tapField(view.field('来月の営業利益'))
    act(() => screen.getByRole('button', { name: 'ほかのボタン' }).focus())
    wait(10)
    expect(panel()).toBeNull()
    tapField(view.field('来月の営業利益'))
    expect(panel()).not.toBeNull()
    view.unmount()
    wait(10)
    expect(panel()).toBeNull()
    expect(document.body.style.paddingBottom).toBe('')
  })

  it('並びは左から「閉じる」「C」（仕訳の金額の欄では、その左に「＋行」）', () => {
    const view = renderNumeric({ asks: asks2 })
    tapField(view.field('来月の営業利益'))
    const names = () => [...panel()!.querySelectorAll(':scope > div:first-child button')].map((b) => b.textContent?.trim())
    expect(names()).toEqual(['閉じる', 'C'])
    cleanup()
    wait(50)
    const single = renderSingle({ onAddLine: vi.fn() })
    tapField(single.field())
    expect(names()).toEqual(['＋行', '閉じる', 'C'])
  })
})

describe('スマホ：キーで打つ（docs/plan.md 6章59・73）', () => {
  it('数字・00 を打つと3桁区切りで出る。⌫ は1字消す', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    tapKey('1', '2', '00', '0')
    expect(field.value).toBe('12,000')
    expect(view.values()[0]).toBe(12000)
    expect(panelValue()).toBe('12,000|')
    tapKey('BS')
    expect(field.value).toBe('1,200')
    expect(view.values()[0]).toBe(1200)
  })

  it('式を打つと、答えをキーの上の行に出す。「入力」で答えを入れて次の欄へ進む', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    tapKey('6', '00', '×', '4')
    expect(field.value).toBe('600×4')
    expect(panelText()).toContain('＝ 2,400（「入力」で入れる）')
    tapKey('ENTER')
    wait(60)
    expect(view.values()[0]).toBe(2400)
    expect(document.activeElement).toBe(view.field('増加率'))
    expect(panelText()).toContain('増加率')
  })

  it('演算を続けて押すと入れかわる。空の欄では ＋×÷ を受けない', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    tapKey('＋', '×')
    expect(field.value).toBe('')
    tapKey('8', '＋', '−')
    expect(field.value).toBe('8−')
  })

  it('小数点だけ・答えの出ない式で「入力」を押すと、わけを出して進まない', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    tapKey('1', '0', '÷', '3')
    expect(panelText()).toContain('整数になりません')
    tapKey('ENTER')
    wait(60)
    expect(document.activeElement).toBe(field)
    expect(panel()).not.toBeNull()
  })

  it('「入力」は答えを入れるだけで、解答しない。埋める欄が残っていなければ、欄を離れてキーを閉じる', () => {
    const onComplete = vi.fn()
    const view = renderNumeric({ asks: asks2, onComplete })
    tapField(view.field('来月の営業利益'))
    tapKey('5', 'ENTER')
    wait(60)
    expect(document.activeElement).toBe(view.field('増加率'))
    expect(onComplete).not.toHaveBeenCalled()
    tapKey('2', 'ENTER')
    wait(60)
    expect(onComplete).toHaveBeenCalledExactlyOnceWith(false)
    expect(panel()).toBeNull()
    expect(view.values()).toEqual([5, 2])
  })

  it('⌫ を長押しすると全部消える。「C」でも全部消える（空のときは押せない）', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    const clear = screen.getByRole('button', { name: '全部消す' }) as HTMLButtonElement
    expect(clear.disabled).toBe(true)
    tapKey('1', '2', '3')
    const bs = keyPoint('BS')
    fingerDown(bs.x, bs.y)
    wait(500)
    fingerUp(bs.x, bs.y)
    expect(field.value).toBe('')
    expect(view.values()[0]).toBeNull()
    tapKey('4', '5')
    wait(500)
    expect(clear.disabled).toBe(false)
    fireEvent.click(clear)
    expect(field.value).toBe('')
    expect(panel()).not.toBeNull()
    expect(document.activeElement).toBe(field)
  })

  it('キーとキーのすき間・いちばん上の段の少し上を押しても、いちばん近いキーが打てる', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    const seven = keyPoint('7')
    // 7 と 8 のあいだ（7 寄り）
    fingerDown(seven.x + 34, seven.y)
    fingerUp(seven.x + 34, seven.y)
    wait(50)
    // 7 の15px上
    fingerDown(seven.x, seven.y - 22 - 15)
    fingerUp(seven.x, seven.y - 22 - 15)
    wait(50)
    expect(field.value).toBe('77')
  })

  it('前の指を離す前に次の指が着いても、押した順に入る', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    const one = keyPoint('1')
    const two = keyPoint('2')
    fingerDown(one.x, one.y, 1)
    fingerDown(two.x, two.y, 2)
    expect(field.value).toBe('1')
    fingerUp(one.x, one.y, 1)
    fingerUp(two.x, two.y, 2)
    expect(field.value).toBe('12')
  })

  it('押したキーから大きくずらして離すと、打たない（打たなかった押しを端末に残す）', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    const five = keyPoint('5')
    fingerDown(five.x, five.y)
    fingerUp(five.x, five.y + 80)
    expect(field.value).toBe('')
    expect(loadKeypadMisses().map((m) => `${m.reason}:${m.key}`)).toEqual(['far:5'])
  })

  it('指の知らせが来ない押し方（読み上げの操作など）でも、クリックで打てる。指で押した直後のクリックは二重に打たない', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    const button = panel()!.querySelector('button[data-key="5"]')!
    wait(1000)
    fireEvent.click(button)
    expect(field.value).toBe('5')
    const five = keyPoint('5')
    fingerDown(five.x, five.y)
    fingerUp(five.x, five.y)
    fireEvent.click(button)
    expect(field.value).toBe('55')
  })
})

describe('スマホ：押しそこないの守り（docs/plan.md 6章74・75・76）', () => {
  it('キーのまわり（板の文字・下の帯の余白）に触って欄から外れても、キーは閉じず、欄へ戻る', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    tapKey('2')
    wait(1000)
    fireEvent.pointerDown(screen.getByTestId('blank'), { clientX: 130, clientY: PANEL_TOP + 280, pointerId: 5, pointerType: 'touch' })
    act(() => field.blur())
    wait(10)
    expect(panel()).not.toBeNull()
    expect(document.activeElement).toBe(field)
    // 入り直しとはみなさない（続けて打つと、足される）
    tapKey('7')
    expect(field.value).toBe('27')
  })

  it('キーの板より上の何もない所・ほかのボタンに触ったときは、閉じる', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    fireEvent.pointerDown(screen.getByTestId('blank'), { clientX: 130, clientY: 300, pointerId: 5, pointerType: 'touch' })
    act(() => field.blur())
    wait(10)
    expect(panel()).toBeNull()
    tapField(field)
    fireEvent.pointerDown(screen.getByRole('button', { name: 'ほかのボタン' }), { clientX: 130, clientY: PANEL_TOP + 280, pointerId: 5, pointerType: 'touch' })
    act(() => field.blur())
    wait(10)
    expect(panel()).toBeNull()
  })

  it('キーを打ってから0.4秒のうちは、「閉じる」「C」「＋行」を受けない', () => {
    const onAddLine = vi.fn()
    const view = renderSingle({ onAddLine })
    const field = view.field()
    tapField(field)
    tapKey('5')
    wait(100)
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    fireEvent.click(screen.getByRole('button', { name: '全部消す' }))
    fireEvent.click(screen.getByRole('button', { name: '行を追加' }))
    wait(10)
    expect(panel()).not.toBeNull()
    expect(field.value).toBe('5')
    expect(onAddLine).not.toHaveBeenCalled()
    expect(loadKeypadMisses().map((m) => `${m.reason}:${m.key}`)).toEqual(['guard:閉じる', 'guard:C', 'guard:＋行'])
    wait(400)
    fireEvent.click(screen.getByRole('button', { name: '行を追加' }))
    wait(10)
    expect(onAddLine).toHaveBeenCalledTimes(1)
    // 足したら、キーを閉じる
    expect(panel()).toBeNull()
  })

  it('「＋行」は、打ちかけの式の答えを渡して足す', () => {
    const onAddLine = vi.fn()
    const view = renderSingle({ onAddLine })
    tapField(view.field())
    tapKey('5', '00', '×', '2')
    wait(500)
    fireEvent.click(screen.getByRole('button', { name: '行を追加' }))
    wait(10)
    expect(onAddLine).toHaveBeenCalledExactlyOnceWith(1000)
  })
})

describe('スマホ：カーソル（docs/plan.md 6章62・70・85）', () => {
  it('キーを長押しして左右になぞると、カーソルが動く。なぞったあとは、押したキーを打たない', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    tapKey('1', '2', '3', '4', '5')
    expect(panelValue()).toBe('12,345|')
    const nine = keyPoint('9')
    fingerDown(nine.x, nine.y)
    wait(400)
    expect(panelText()).toContain('◀ ▶ 左右になぞると、カーソルが動きます')
    // 12px で1文字。左へ36px＝3文字
    fingerMove(nine.x - 36, nine.y)
    expect(panelValue()).toBe('12,|345')
    fingerUp(nine.x - 36, nine.y)
    expect(field.value).toBe('12,345')
    // カーソルの位置に打つ
    tapKey('9')
    expect(field.value).toBe('129,345')
    expect(panelValue()).toBe('129,|345')
    expect(loadKeypadMisses().map((m) => `${m.reason}:${m.key}`)).toEqual(['cursor:9'])
  })

  it('長押ししただけで動かさずに離したら、押したキーを打つ。長押しになる前に指が流れたら、カーソルは動かさない', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    tapKey('1', '2')
    const three = keyPoint('3')
    fingerDown(three.x, three.y)
    wait(450)
    fingerUp(three.x, three.y)
    expect(field.value).toBe('123')
    wait(50)
    const four = keyPoint('4')
    fingerDown(four.x, four.y)
    fingerMove(four.x - 14, four.y)
    wait(450)
    fingerMove(four.x - 44, four.y)
    fingerUp(four.x - 44, four.y)
    // カーソルは右端のまま。押したキー（4）は、少しずれて離しても打つ
    expect(field.value).toBe('1,234')
    expect(panelValue()).toBe('1,234|')
  })

  it('数字の途中を直しても、うしろの0が消えない（1,000 の 1 を消して 5 → 5,000）', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    tapKey('1', '00', '0')
    // もう打っている欄の、1 のすぐ右を押す
    tapField(field, fieldX('1,000', 3))
    expect(panelValue()).toBe('1,|000')
    tapKey('BS')
    expect(field.value).toBe('000')
    tapKey('5')
    expect(field.value).toBe('5,000')
    expect(view.values()[0]).toBe(5000)
  })

  it('もう打っている欄の数字を押すと、押した所にいちばん近い位置にカーソルが入る。欄の中にも線が出る', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    expect(fieldCaret(field)).toBe('right 0px center')
    tapKey('1', '2', '3', '4', '5')
    expect(fieldCaret(field)).toBe('right 0px center')
    // 3 と 4 のあいだから2px右
    tapField(field, fieldX('12,345', 2) + 2)
    expect(panelValue()).toBe('12,3|45')
    expect(fieldCaret(field)).toBe('right 17px center')
    // 文字の左端より左：いちばん左。右端より右：いちばん右
    tapField(field, FIELD.left + 5)
    expect(panelValue()).toBe('|12,345')
    tapField(field, FIELD.right + 3)
    expect(panelValue()).toBe('12,345|')
    // ほかの欄へ移ったら、線は消える
    tapField(view.field('増加率'))
    expect(fieldCaret(field)).toBeNull()
  })

  it('欄の上で左右になぞると、カーソルが指についてくる', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    tapKey('1', '2', '3', '4', '5')
    const y = FIELD.top + 24
    const at = (x: number) => ({ clientX: x, clientY: y, pointerId: 9, pointerType: 'touch' })
    fireEvent.pointerDown(field, at(fieldX('12,345', 1)))
    // 6px より小さい指のゆれでは動かさない
    fireEvent.pointerMove(field, at(fieldX('12,345', 1) - 4))
    expect(panelValue()).toBe('12,345|')
    fireEvent.pointerMove(field, at(fieldX('12,345', 3)))
    expect(panelValue()).toBe('12,|345')
    fireEvent.pointerMove(field, at(fieldX('12,345', 4)))
    expect(panelValue()).toBe('1|2,345')
    fireEvent.pointerUp(field, at(fieldX('12,345', 4)))
    expect(panelValue()).toBe('1|2,345')
    // 画面を縦に送る動きになったとき（取り消し）は、動かさない
    fireEvent.pointerDown(field, at(fieldX('12,345', 0)))
    fireEvent.pointerCancel(field, at(fieldX('12,345', 0)))
    expect(panelValue()).toBe('1|2,345')
  })

  it('「入力」を押したら、進めなかったときも、カーソルは右端に戻る', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    tapKey('1', '0', '÷', '3')
    tapField(field, fieldX('10÷3', 2))
    expect(panelValue()).toBe('10|÷3')
    tapKey('ENTER')
    wait(60)
    expect(document.activeElement).toBe(field)
    expect(panelValue()).toBe('10÷3|')
  })

  it('「入力」で次の欄へ進んだら、カーソルは右端に戻る', () => {
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    tapField(field)
    tapKey('1', '2', '3')
    tapField(field, fieldX('123', 2))
    expect(panelValue()).toBe('1|23')
    tapKey('ENTER')
    wait(60)
    tapKey('4', '5')
    expect(view.field('増加率').value).toBe('45')
    expect(panelValue()).toBe('45|')
  })
})

describe('スマホ：値の入った欄に入り直す（docs/plan.md 6章84）', () => {
  const filled = () => {
    const view = renderNumeric({ asks: asks2, initial: [{ value: 8000 }, { value: 12 }] })
    tapField(view.field('増加率'))
    tapField(view.field('来月の営業利益'))
    return view
  }

  it('入り直すと、欄とキーの上の行に色が付く。数字を打つと置きかわり、続けて打つと足される', () => {
    const view = filled()
    const field = view.field('来月の営業利益')
    expect(panelValue()).toBe('[8,000]')
    expect(panelText()).toContain('打つと置きかわります（⌫ は1字消す）')
    expect(field.className).toContain('bg-brand-100')
    expect(fieldCaret(field)).toBeNull()
    tapKey('5')
    expect(field.value).toBe('5')
    expect(field.className).not.toContain('bg-brand-100')
    expect(panelValue()).toBe('5|')
    tapKey('00')
    expect(field.value).toBe('500')
  })

  it('演算を最初に打つと前の値に続け、⌫ を最初に押すと右端の1字だけ消える', () => {
    const view = filled()
    const first = view.field('来月の営業利益')
    tapKey('BS')
    expect(first.value).toBe('800')
    tapField(view.field('増加率'))
    expect(panelValue()).toBe('[12]')
    tapKey('＋', '3')
    expect(view.field('増加率').value).toBe('12＋3')
    expect(panelText()).toContain('＝ 15（「入力」で入れる）')
  })

  it('入り直した欄をもう一度押すと、色が外れて、押した所にカーソルが入る', () => {
    const view = filled()
    const field = view.field('来月の営業利益')
    tapField(field, fieldX('8,000', 3))
    expect(panelValue()).toBe('8,|000')
    expect(field.className).not.toContain('bg-brand-100')
    tapKey('1')
    expect(field.value).toBe('81,000')
  })

  it('長押し→なぞるでカーソルを動かしても、置きかえはやめる', () => {
    const view = filled()
    const field = view.field('来月の営業利益')
    const nine = keyPoint('9')
    fingerDown(nine.x, nine.y)
    wait(400)
    fingerMove(nine.x - 12, nine.y)
    fingerUp(nine.x - 12, nine.y)
    expect(panelValue()).toBe('8,00|0')
    tapKey('7')
    expect(field.value).toBe('80,070')
  })

  it('「C」は全部消す。空の欄・「閉じる」のあとに入り直した欄', () => {
    const view = filled()
    const field = view.field('来月の営業利益')
    wait(500)
    fireEvent.click(screen.getByRole('button', { name: '全部消す' }))
    expect(field.value).toBe('')
    tapKey('3')
    expect(field.value).toBe('3')
    wait(500)
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    wait(10)
    // 「閉じる」で離れたあとに入り直すと、置きかえになる
    tapField(field)
    expect(panelValue()).toBe('[3]')
    tapKey('9')
    expect(field.value).toBe('9')
  })

  it('式を打ったまま別の欄へ移ると、答えが入る', () => {
    const view = renderNumeric({ asks: asks2, initial: [{ value: null }, { value: 12 }] })
    tapField(view.field('来月の営業利益'))
    tapKey('6', '00', '×', '4')
    tapField(view.field('増加率'))
    expect(view.values()).toEqual([2400, 12])
    expect(panelValue()).toBe('[12]')
  })
})
