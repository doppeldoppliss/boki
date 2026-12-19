// @vitest-environment jsdom
// PCの金額・数値の欄の動きを固定するテスト（docs/plan.md 6章87）。作りを整理しても、ここに書いた使い勝手が変わらないことを確かめる。
// 文字を打つ・消す・カーソルを動かす、はブラウザの動きをまねる道具（user-event）にまかせている
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SETTLE_EVENT, type SettleDetail, settleActiveFormula } from './settleFormula'
import { renderNumeric, renderSingle, setDevice } from './testing/amountHarness'

const asks2 = [
  { label: '来月の営業利益', value: 2400, unit: '円' },
  { label: '増加率', value: 20, unit: '％' },
]
const askWithDirection = [
  { label: '価格差異', value: 300, unit: '円', direction: '借方' as const },
  { label: '数量差異', value: 200, unit: '円' },
]

/** 待ち時間0の処理（式の答えを入れてから次へ進む、など）を済ませる */
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 5)))

const status = () => document.querySelector('[role="status"], [role="alert"]')?.textContent ?? null
const selection = (input: HTMLInputElement) => [input.selectionStart, input.selectionEnd]

beforeEach(() => setDevice('pc'))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('PC：数字を打つ（docs/plan.md 6章44・70）', () => {
  it('打った数字は3桁区切りで出て、値は数になる。欄は端末のキーボードで打てる', async () => {
    const user = userEvent.setup()
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    expect(field.readOnly).toBe(false)
    expect(field.inputMode).toBe('numeric')
    await user.click(field)
    await user.keyboard('1250000')
    expect(field.value).toBe('1,250,000')
    expect(view.values()).toEqual([1250000, null])
  })

  it('全角の数字・カンマ・「円」が混じっていても読む。全部消すと未入力に戻る', async () => {
    const user = userEvent.setup()
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    await user.click(field)
    await user.paste('１，２００円')
    expect(view.values()[0]).toBe(1200)
    expect(field.value).toBe('1,200')
    await user.clear(field)
    expect(view.values()[0]).toBeNull()
    expect(field.value).toBe('')
  })

  it('△ などのマイナスの印は数字に読まず、知らせを出す（値は変えない）', async () => {
    const user = userEvent.setup()
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    await user.click(field)
    await user.keyboard('300')
    await user.paste('△')
    expect(status()).toBe('答えはすべて0以上の整数です。小数点やマイナスは入れられません。')
    expect(view.values()[0]).toBe(300)
  })

  it('数字の途中を直しても、カーソルは同じ数字の左に残る（1,250,000 の 2 を消して 3 →1,350,000）', async () => {
    const user = userEvent.setup()
    const view = renderNumeric({ asks: asks2, initial: [{ value: 1250000 }, { value: null }] })
    const field = view.field('来月の営業利益')
    await user.click(field)
    // 「1,2|50,000」：2 のすぐ右にカーソル
    await user.type(field, '{Backspace}3', { initialSelectionStart: 3, initialSelectionEnd: 3, skipClick: true })
    expect(field.value).toBe('1,350,000')
    expect(view.values()[0]).toBe(1350000)
    expect(selection(field)).toEqual([3, 3])
  })

  it('カンマのすぐ右の Backspace は、カンマの左の数字を消す', async () => {
    const user = userEvent.setup()
    const view = renderNumeric({ asks: asks2, initial: [{ value: 123456 }, { value: null }] })
    const field = view.field('来月の営業利益')
    await user.click(field)
    // 「123,|456」
    await user.type(field, '{Backspace}', { initialSelectionStart: 4, initialSelectionEnd: 4, skipClick: true })
    expect(field.value).toBe('12,456')
    expect(view.values()[0]).toBe(12456)
  })

  it('先頭の数字を消しても、うしろの0は残る（1,000 の 1 を消して 5 → 5,000）', async () => {
    const user = userEvent.setup()
    const view = renderNumeric({ asks: asks2, initial: [{ value: 1000 }, { value: null }] })
    const field = view.field('来月の営業利益')
    await user.click(field)
    await user.type(field, '{Backspace}', { initialSelectionStart: 1, initialSelectionEnd: 1, skipClick: true })
    expect(field.value).toBe('000')
    await user.keyboard('5')
    expect(field.value).toBe('5,000')
    expect(view.values()[0]).toBe(5000)
  })
})

describe('PC：欄に式を打つ（docs/plan.md 6章44）', () => {
  it('式を打つと答えを下に出し、Enter で答えを入れて、そのまま次の欄へ進む', async () => {
    const user = userEvent.setup()
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    await user.click(field)
    await user.keyboard('600*4')
    expect(field.value).toBe('600*4')
    expect(status()).toBe('＝ 2,400（Enter で入れる）')
    // 式を打ち始める前の数（600）が値のまま。答えを入れるまでは変えない
    expect(view.values()[0]).toBe(600)
    await user.keyboard('{Enter}')
    await settle()
    expect(view.values()[0]).toBe(2400)
    expect(field.value).toBe('2,400')
    expect(status()).toBeNull()
    expect(document.activeElement).toBe(view.field('増加率'))
  })

  it('打ちかけの式は、そこまでの値を出す。答えがマイナスなら、符号を外して入れる', async () => {
    const user = userEvent.setup()
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    await user.click(field)
    await user.keyboard('4000+')
    expect(status()).toBe('＝ 4,000（式の途中。Enter で入れる）')
    await user.clear(field)
    await user.keyboard('500-820')
    expect(status()).toBe('＝ −320（マイナス。Enter で 320 を入れる）')
    await user.keyboard('{Enter}')
    await settle()
    expect(view.values()[0]).toBe(320)
  })

  it('答えの出ない式で Enter を押すと、わけを出して進まない', async () => {
    const user = userEvent.setup()
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    await user.click(field)
    await user.keyboard('(')
    // 打っている途中は知らせない
    expect(status()).toBeNull()
    await user.keyboard('{Enter}')
    expect(status()).toBe('式が途中です')
    expect(document.activeElement).toBe(field)
    await user.clear(field)
    await user.keyboard('10/3')
    expect(status()).toBe('整数になりません')
    await user.keyboard('{Enter}')
    await settle()
    // 値は、式を打ち始める前の数（10）のまま
    expect(view.values()[0]).toBe(10)
    expect(document.activeElement).toBe(field)
  })

  it('式を打ったまま欄を離れると、答えが入る。答えの出ない式は消えて、式を打ち始める前の数に戻る', async () => {
    const user = userEvent.setup()
    const view = renderNumeric({ asks: asks2, initial: [{ value: null }, { value: 15 }] })
    const first = view.field('来月の営業利益')
    const second = view.field('増加率')
    await user.click(first)
    await user.keyboard('600*4')
    await user.click(second)
    expect(view.values()).toEqual([2400, 15])
    // 2つ目の欄は入り直しなので全体が選ばれている。式で置きかえてから離れる
    await user.keyboard('10/3')
    expect(second.value).toBe('10/3')
    await user.click(screen.getByTestId('blank'))
    act(() => second.blur())
    // 戻るのは、入り直す前の 15 ではなく、演算を打つ前に打った 10（今の動きをそのまま固定している）
    expect(second.value).toBe('10')
    expect(view.values()).toEqual([2400, 10])
  })

  it('Escape で式をやめて、前の値に戻る', async () => {
    const user = userEvent.setup()
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    await user.click(field)
    await user.keyboard('700')
    await user.keyboard('*3')
    expect(field.value).toBe('700*3')
    await user.keyboard('{Escape}')
    expect(field.value).toBe('700')
    expect(view.values()[0]).toBe(700)
  })

  it('解答の前の知らせで、打ちかけの式を答えにする（答えが出なければ blocked）', async () => {
    const user = userEvent.setup()
    const view = renderNumeric({ asks: asks2 })
    const field = view.field('来月の営業利益')
    await user.click(field)
    expect(settleActiveFormula()).toBe('none')
    await user.keyboard('600*4')
    let result: SettleDetail['result']
    act(() => {
      result = settleActiveFormula()
    })
    expect(result!).toBe('committed')
    expect(view.values()[0]).toBe(2400)
    await user.keyboard('/7')
    const detail: SettleDetail = {}
    act(() => {
      field.dispatchEvent(new CustomEvent(SETTLE_EVENT, { detail }))
    })
    expect(detail.result).toBe('blocked')
    expect(status()).toBe('整数になりません')
  })
})

describe('PC：Enter で進む・行を足す（docs/plan.md 6章53）', () => {
  it('Enter で次のまだ入れていない欄へ進み、残っていなければ解答する', async () => {
    const user = userEvent.setup()
    const onComplete = vi.fn()
    const view = renderNumeric({ asks: asks2, onComplete })
    await user.click(view.field('来月の営業利益'))
    await user.keyboard('2400{Enter}')
    expect(document.activeElement).toBe(view.field('増加率'))
    expect(onComplete).not.toHaveBeenCalled()
    await user.keyboard('20{Enter}')
    expect(onComplete).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('解答できなかったときは、欄にカーソルを戻す', async () => {
    const user = userEvent.setup()
    const view = renderNumeric({ asks: asks2, initial: [{ value: 2400 }, { value: null }], onComplete: () => false })
    const second = view.field('増加率')
    await user.click(second)
    await user.keyboard('20{Enter}')
    expect(document.activeElement).toBe(second)
  })

  it('向きを問う値は、Enter で向きのボタンへ移る。1・2 で選ぶと次の欄へ進む', async () => {
    const user = userEvent.setup()
    const view = renderNumeric({ asks: askWithDirection })
    await user.click(view.field('価格差異'))
    await user.keyboard('300{Enter}')
    const group = screen.getByRole('group', { name: '価格差異の向き' })
    expect(group.contains(document.activeElement)).toBe(true)
    // 向きのボタンでは、1・2 のほかの数字は何もしない
    await user.keyboard('5')
    expect(view.values()).toEqual([300, null])
    await user.keyboard('2')
    await settle()
    expect(view.directions()[0]).toBe('貸方')
    expect(document.activeElement).toBe(view.field('数量差異'))
  })

  it('Shift・Ctrl を押しながらの Enter は、何もしない', async () => {
    const user = userEvent.setup()
    const onComplete = vi.fn()
    const view = renderNumeric({ asks: asks2, onComplete })
    const field = view.field('来月の営業利益')
    await user.click(field)
    await user.keyboard('2400{Shift>}{Enter}{/Shift}{Control>}{Enter}{/Control}')
    expect(document.activeElement).toBe(field)
    expect(onComplete).not.toHaveBeenCalled()
  })

  it('Shift＋↓・Ctrl＋↓ で行を足す。式を打っていたら、その答えを渡す', async () => {
    const user = userEvent.setup()
    const onAddLine = vi.fn()
    const view = renderSingle({ onAddLine })
    await user.click(view.field())
    await user.keyboard('500{Shift>}{ArrowDown}{/Shift}')
    expect(onAddLine).toHaveBeenLastCalledWith()
    await user.keyboard('*2{Control>}{ArrowDown}{/Control}')
    expect(onAddLine).toHaveBeenLastCalledWith(1000)
    expect(onAddLine).toHaveBeenCalledTimes(2)
  })

  it('答えの出ない式のまま行を足そうとすると、わけを出して足さない', async () => {
    const user = userEvent.setup()
    const onAddLine = vi.fn()
    const view = renderSingle({ onAddLine })
    await user.click(view.field())
    await user.keyboard('({Shift>}{ArrowDown}{/Shift}')
    expect(onAddLine).not.toHaveBeenCalled()
    expect(status()).toBe('式が途中です')
  })
})

describe('PC：日本語入力（全角）で打つ', () => {
  it('変換が確定するまでは打ったままを出し、確定したら数として読む（二重に入らない）', () => {
    const view = renderSingle()
    const field = view.field()
    act(() => field.focus())
    fireEvent.compositionStart(field)
    fireEvent.input(field, { target: { value: '１２' }, isComposing: true })
    expect(field.value).toBe('１２')
    expect(view.value()).toBeNull()
    fireEvent.compositionEnd(field, { data: '１２' })
    expect(view.value()).toBe(12)
    expect(field.value).toBe('12')
  })

  it('変換を確定する Enter では、次の欄へ進まない', () => {
    const onEnter = vi.fn()
    const view = renderSingle({ onEnter })
    const field = view.field()
    act(() => field.focus())
    fireEvent.keyDown(field, { key: 'Enter', keyCode: 229 })
    fireEvent.keyDown(field, { key: 'Enter', isComposing: true })
    expect(onEnter).not.toHaveBeenCalled()
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(onEnter).toHaveBeenCalledExactlyOnceWith(true)
  })
})

describe('PC：値の入った欄に入り直す（docs/plan.md 6章84）', () => {
  const filled = () => renderNumeric({ asks: asks2, initial: [{ value: 8000 }, { value: 12 }] })

  it('入り直すと全体が選ばれ、数字を打つと置きかわる。続けて打つと足される', async () => {
    const user = userEvent.setup()
    const view = filled()
    const first = view.field('来月の営業利益')
    await user.click(view.field('増加率'))
    await user.click(first)
    expect(selection(first)).toEqual([0, 5])
    await user.keyboard('5')
    expect(first.value).toBe('5')
    await user.keyboard('00')
    expect(first.value).toBe('500')
    expect(view.values()[0]).toBe(500)
  })

  it('演算を最初に打つと、消さずに前の値に続ける', async () => {
    const user = userEvent.setup()
    const view = filled()
    const second = view.field('増加率')
    await user.click(view.field('来月の営業利益'))
    await user.click(second)
    await user.keyboard('+')
    expect(second.value).toBe('12+')
    await user.keyboard('3')
    expect(status()).toBe('＝ 15（Enter で入れる）')
  })

  it('Backspace を最初に押すと、右端の1字だけ消える', async () => {
    const user = userEvent.setup()
    const view = filled()
    const first = view.field('来月の営業利益')
    await user.click(view.field('増加率'))
    await user.click(first)
    await user.keyboard('{Backspace}')
    expect(first.value).toBe('800')
    expect(view.values()[0]).toBe(800)
  })

  it('矢印でカーソルを動かしてから打つと、置きかわらずに、そこへ入る', async () => {
    const user = userEvent.setup()
    const view = filled()
    const first = view.field('来月の営業利益')
    await user.click(view.field('増加率'))
    await user.click(first)
    await user.keyboard('{ArrowLeft}7')
    expect(first.value).toBe('78,000')
  })

  it('もう入っている欄をもう一度押してから演算を打っても、前の値に続けない（置きかえの印が下りている）', async () => {
    const user = userEvent.setup()
    const view = filled()
    const second = view.field('増加率')
    await user.click(view.field('来月の営業利益'))
    await user.click(second)
    // 2回目の押し：カーソルを置く（ここでは全体を選び直して、印が下りたことだけを見る）
    fireEvent.mouseDown(second)
    second.setSelectionRange(0, 2)
    await user.keyboard('+')
    expect(second.value).toBe('+')
  })

  it('Tab で入っても、打つと置きかわる', async () => {
    const user = userEvent.setup()
    const view = filled()
    await user.click(view.field('来月の営業利益'))
    await user.tab()
    const second = view.field('増加率')
    expect(document.activeElement).toBe(second)
    await user.keyboard('20')
    expect(second.value).toBe('20')
  })

  it('ほかのタブ・アプリへ切りかえて戻っただけなら、置きかえない', async () => {
    const user = userEvent.setup()
    const view = renderNumeric({ asks: asks2 })
    const first = view.field('来月の営業利益')
    await user.click(first)
    await user.keyboard('750')
    // 切りかえたときは、欄がページの中ではフォーカスを持ったまま、離れた・戻った知らせだけが届く
    fireEvent.focusOut(first)
    fireEvent.focusIn(first)
    expect(selection(first)).toEqual([3, 3])
    await user.keyboard('1')
    expect(first.value).toBe('7,501')
  })

  it('空の欄・採点後の欄は選ばない', async () => {
    const user = userEvent.setup()
    const view = renderNumeric({ asks: asks2, initial: [{ value: null }, { value: 12 }] })
    const first = view.field('来月の営業利益')
    await user.click(view.field('増加率'))
    await user.click(first)
    await user.keyboard('5')
    expect(first.value).toBe('5')
    cleanup()
    const graded = renderSingle({ initial: 8000, readOnly: true, mark: 'wrong' })
    const field = graded.field()
    expect(field.readOnly).toBe(true)
    expect(field.tabIndex).toBe(-1)
    expect(field.getAttribute('aria-label')).toBe('金額（まちがい）')
    expect(field.getAttribute('aria-invalid')).toBe('true')
  })
})

describe('PC：そのほか', () => {
  it('問題を出したとき、最初の欄にカーソルを置く', () => {
    const view = renderNumeric({ asks: asks2, autoFocus: true })
    expect(document.activeElement).toBe(view.field('来月の営業利益'))
  })

  it('見出し・単位など欄のまわりを押しても、その欄に入る', async () => {
    const user = userEvent.setup()
    const view = renderNumeric({ asks: asks2 })
    await user.click(screen.getByText('％'))
    expect(document.activeElement).toBe(view.field('増加率'))
  })

  it('外から値が変わったら、欄もその値になる', async () => {
    const user = userEvent.setup()
    const view = renderSingle({ initial: 1000 })
    const field = view.field()
    await user.click(field)
    await user.type(field, '{Backspace}', { initialSelectionStart: 1, initialSelectionEnd: 1, skipClick: true })
    expect(field.value).toBe('000')
    fireEvent.click(screen.getByTestId('set-external'))
    expect(field.value).toBe('777')
  })

  it('PCでは、スマホのキーは出ない', async () => {
    const user = userEvent.setup()
    const view = renderNumeric({ asks: asks2 })
    await user.click(view.field('来月の営業利益'))
    expect(document.querySelector('[data-keypad-panel]')).toBeNull()
  })
})
