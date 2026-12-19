// 金額・数値の欄（AmountInput）とスマホのキー（AmountKeypad）を、画面を出さずに試すための土台（テスト専用。アプリには入らない。docs/plan.md 6章87）。
// 画面のない環境（jsdom）には、端末の種類・物の位置・文字の幅がないので、ここで決めて渡す。
// iPhone そのものの動き（指の当たり方、フォーカスが外れる順番のくせ）は、ここでは再現できない
import { act, fireEvent, render } from '@testing-library/react'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'
import type { NumericInput as NumericInputValue } from '../../domain/scoring'
import type { NumericValue } from '../../domain/types'
import { AmountInput } from '../AmountInput'
import { AmountKeypad } from '../AmountKeypad'
import { NumericInput } from '../NumericInput'

/** 端末を決める（欄を出す前に呼ぶ）。pc：幅が広く、マウスとキーボード。phone：幅が狭く、指で操作する */
export function setDevice(device: 'pc' | 'phone'): void {
  const answers: Record<string, boolean> = {
    '(min-width: 768px)': device === 'pc',
    '(pointer: coarse)': device === 'phone',
    '(hover: hover) and (pointer: fine)': device === 'pc',
  }
  window.matchMedia = ((query: string) => ({
    matches: answers[query] ?? false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

// ───── 物の位置（スマホ幅375pxの画面に近い数） ─────

/** キーの並び（AmountKeypad の KEYS と同じ順。5列×4段） */
const KEY_ORDER = ['7', '8', '9', '÷', 'BS', '4', '5', '6', '×', '(', '1', '2', '3', '−', ')', '0', '00', '.', '＋', 'ENTER'] as const
export type PadKey = (typeof KEY_ORDER)[number]

const KEY_W = 65
const KEY_H = 44
const KEY_GAP = 6
const GRID_LEFT = 13
const GRID_TOP = 543
/** キーの板の上の縁 */
export const PANEL_TOP = 490
/** 欄：幅144・高さ48。i 番目の欄は、上から 100 ＋ 88×i */
export const FIELD = { left: 32, right: 176, top: 100, step: 88, height: 48 }
/** 文字の幅（数字 9px、カンマ 4px、ほか 9px） */
const DIGIT_W = 9
const COMMA_W = 4

const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON: () => ({}) }) as DOMRect

function keyRect(key: string): DOMRect | null {
  const i = (KEY_ORDER as readonly string[]).indexOf(key)
  if (i < 0) return null
  return rect(GRID_LEFT + (i % 5) * (KEY_W + KEY_GAP), GRID_TOP + Math.floor(i / 5) * (KEY_H + KEY_GAP), KEY_W, KEY_H)
}

/** キーのまん中の点 */
export function keyPoint(key: PadKey): { x: number; y: number } {
  const r = keyRect(key)!
  return { x: r.left + KEY_W / 2, y: r.top + KEY_H / 2 }
}

/** 物の位置と文字の幅を決める（テストの前に1回呼ぶ） */
export function installLayout(): void {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const el = this as HTMLElement
    const key = el.dataset?.key
    if (key !== undefined) return keyRect(key) ?? rect(0, 0, 0, 0)
    if (el.matches('[data-keypad-panel]')) return rect(0, PANEL_TOP, 375, 252)
    if (el.matches('[data-keypad-grid]')) return rect(GRID_LEFT, GRID_TOP, 5 * KEY_W + 4 * KEY_GAP, 4 * KEY_H + 3 * KEY_GAP)
    if (el instanceof HTMLInputElement && el.dataset.amount !== undefined) {
      const i = [...document.querySelectorAll('input[data-amount]')].indexOf(el)
      return rect(FIELD.left, FIELD.top + FIELD.step * i, FIELD.right - FIELD.left, FIELD.height)
    }
    // 文字の幅を測る見えない要素（fieldCaret.ts）
    if (el.style?.visibility === 'hidden' && el.style.whiteSpace === 'pre') {
      let width = 0
      for (const c of el.textContent ?? '') width += c === ',' || c === '，' ? COMMA_W : DIGIT_W
      return rect(0, 0, width, 20)
    }
    return rect(0, 0, 0, 0)
  })
  // 欄の中の幅（余白・枠は 0 として扱う）
  Object.defineProperty(HTMLInputElement.prototype, 'clientWidth', { configurable: true, get: () => FIELD.right - FIELD.left })
  window.scrollBy = vi.fn() as unknown as typeof window.scrollBy
}

/** 欄の中で、右から n 文字目（数字だけ数える）の左の境目の x。text は欄に出ている文字 */
export function fieldX(text: string, digitsToRight: number): number {
  let x = FIELD.right
  let left = digitsToRight
  for (let i = text.length - 1; i >= 0 && left > 0; i--) {
    const c = text[i]!
    x -= c === ',' ? COMMA_W : DIGIT_W
    if (c !== ',') left--
  }
  return x
}

// ───── 欄を出す ─────

interface NumericProps {
  asks: NumericValue[]
  initial?: NumericInputValue[]
  /** 解答したときに呼ぶ（submit：解答してよいか）。false を返すと、解答できなかったことにする */
  onComplete?: (submit: boolean) => boolean | void
  autoFocus?: boolean
}

function NumericHarness({ asks, initial, onComplete, autoFocus }: NumericProps) {
  const [value, setValue] = useState<NumericInputValue[]>(initial ?? asks.map(() => ({ value: null })))
  return (
    <MemoryRouter>
      <NumericInput asks={asks} value={value} onChange={setValue} onComplete={onComplete} autoFocus={autoFocus} />
      <div data-testid="values">{JSON.stringify(value.map((v) => v.value))}</div>
      <div data-testid="directions">{JSON.stringify(value.map((v) => v.direction ?? null))}</div>
      <button type="button">ほかのボタン</button>
      <div data-testid="blank">何もない所</div>
      <AmountKeypad />
    </MemoryRouter>
  )
}

/** 数値問題の欄（NumericInput）とスマホのキーを出す。本物の欄の並びと、Enter・「入力」で次へ進む動きをそのまま使う */
export function renderNumeric(props: NumericProps) {
  const view = render(<NumericHarness {...props} />)
  const values = () => JSON.parse(view.getByTestId('values').textContent ?? '[]') as (number | null)[]
  const directions = () => JSON.parse(view.getByTestId('directions').textContent ?? '[]') as (string | null)[]
  const field = (label: string) => view.getByLabelText(label) as HTMLInputElement
  return { ...view, values, directions, field }
}

interface SingleProps {
  initial?: number | null
  readOnly?: boolean
  mark?: 'ok' | 'wrong' | null
  onEnter?: (complete: boolean) => void
  onAddLine?: (amount?: number) => void
}

function SingleHarness({ initial = null, readOnly, mark, onEnter, onAddLine }: SingleProps) {
  const [value, setValue] = useState<number | null>(initial)
  return (
    <MemoryRouter>
      <AmountInput value={value} onChange={setValue} label="金額" readOnly={readOnly} mark={mark} onEnter={onEnter} onAddLine={onAddLine} />
      <div data-testid="value">{JSON.stringify(value)}</div>
      <button type="button" data-testid="set-external" onClick={() => setValue(777)}>
        外から値を変える
      </button>
      <button type="button">ほかのボタン</button>
      <AmountKeypad />
    </MemoryRouter>
  )
}

/** 金額の欄を1つだけ出す（行を足すキー・採点後の表示など、欄そのものの動き用） */
export function renderSingle(props: SingleProps = {}) {
  const view = render(<SingleHarness {...props} />)
  const value = () => JSON.parse(view.getByTestId('value').textContent ?? 'null') as number | null
  const field = () => view.getByLabelText(/^金額/) as HTMLInputElement
  return { ...view, value, field }
}

// ───── スマホのキーを指で押すまね ─────

/** キーの板（出ていなければ null） */
export function panel(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-keypad-panel]')
}

const grid = (): HTMLElement => {
  const el = document.querySelector<HTMLElement>('[data-keypad-grid]')
  if (!el) throw new Error('キーが出ていない')
  return el
}

/** その点にある物（キーのボタン。キーの外なら、キーの並びの当たり判定の板） */
function elementAt(x: number, y: number): HTMLElement {
  for (const key of KEY_ORDER) {
    const r = keyRect(key)!
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
      const button = grid().querySelector<HTMLElement>(`button[data-key="${key}"]`)
      if (button) return button
    }
  }
  return grid().querySelector<HTMLElement>('div[aria-hidden="true"]') ?? grid()
}

/** 指を着ける */
export function fingerDown(x: number, y: number, id = 1): void {
  fireEvent.pointerDown(elementAt(x, y), { clientX: x, clientY: y, pointerId: id, pointerType: 'touch', bubbles: true })
}
/** 着けたまま動かす */
export function fingerMove(x: number, y: number, id = 1): void {
  fireEvent.pointerMove(grid(), { clientX: x, clientY: y, pointerId: id, pointerType: 'touch', bubbles: true })
}
/** 指を離す */
export function fingerUp(x: number, y: number, id = 1): void {
  fireEvent.pointerUp(grid(), { clientX: x, clientY: y, pointerId: id, pointerType: 'touch', bubbles: true })
}

/** 時間を進める（待ち時間の処理・描き直しも済ませる） */
export function wait(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

/** キーを1つ押す（押して、すぐ離す）。続けて呼ぶと、あいだを50msあける */
export function tapKey(...keys: PadKey[]): void {
  for (const key of keys) {
    const { x, y } = keyPoint(key)
    fingerDown(x, y)
    fingerUp(x, y)
    wait(50)
  }
}

/** スマホで欄を押して入る（指で押すと、欄にフォーカスが入ってから「押した」が届く） */
export function tapField(input: HTMLInputElement, x?: number): void {
  const r = input.getBoundingClientRect()
  const at = { clientX: x ?? r.right - 4, clientY: r.top + r.height / 2, pointerId: 9, pointerType: 'touch', bubbles: true }
  fireEvent.pointerDown(input, at)
  act(() => input.focus())
  fireEvent.pointerUp(input, at)
  fireEvent.click(input, at)
  wait(10)
}

/** キーの上の行に出ている文字（「欄の名前：打っている数」と、その下の案内） */
export function panelText(): string {
  return panel()?.querySelector('p')?.textContent ?? ''
}

/** キーの上の行の数・式を、カーソルの位置に「|」を入れて返す（入り直して全体を選んでいるときは「[…]」） */
export function panelValue(): string | null {
  const b = panel()?.querySelector('p > span b')
  if (!b) return null
  if (b.querySelector('[data-reentry]')) return `[${b.textContent}]`
  let s = ''
  for (const node of b.childNodes) s += node instanceof HTMLElement && node.dataset.caret !== undefined ? '|' : (node.textContent ?? '')
  return s
}
