// スマホの金額の欄の中の、カーソルの位置（docs/plan.md 6章85）。
// スマホの欄は、端末に「打てない欄」と思わせている（6章59）ので、ブラウザはカーソルを出さず、押した所の文字の位置も教えてくれない。
// 欄と同じ字で文字の幅を測って、カーソルの線を引く所と、押した所にいちばん近い位置を決める。
// 位置は、スマホのキーと同じ「カーソルより右にある文字の数（カンマは数えない）」（domain/amount.ts の moveCaret）
import { caretIndex, moveCaret } from '../domain/amount'
import { nearestCaretTail } from './keypadTaps'

/** 文字の幅を測るための、見えない要素（1つを使い回す） */
let ruler: HTMLSpanElement | null = null

/** 欄と同じ字にそろえた、幅を測る関数 */
function rulerFor(style: CSSStyleDeclaration): (text: string) => number {
  if (ruler === null || !ruler.isConnected) {
    ruler = document.createElement('span')
    ruler.setAttribute('aria-hidden', 'true')
    ruler.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:pre;pointer-events:none'
    document.body.appendChild(ruler)
  }
  const el = ruler
  el.style.fontFamily = style.fontFamily
  el.style.fontSize = style.fontSize
  el.style.fontWeight = style.fontWeight
  el.style.fontStyle = style.fontStyle
  el.style.fontStretch = style.fontStretch
  el.style.fontVariantNumeric = style.fontVariantNumeric
  el.style.fontFeatureSettings = style.fontFeatureSettings
  el.style.letterSpacing = style.letterSpacing
  return (text) => {
    el.textContent = text
    return el.getBoundingClientRect().width
  }
}

const px = (value: string): number => Number.parseFloat(value) || 0

/**
 * カーソルの位置ごとの、カーソルの右にある文字の幅（widths[tail]）と、欄の右の余白。
 * 文字が欄からはみ出しているとき（長い式）は null（欄のどこにどの文字が出ているかが決まらないので、線も引かず、押した所も読まない。
 * キーの上の行のカーソルと、長押し→なぞる動きは使える）
 */
function measure(input: HTMLInputElement, text: string): { widths: number[]; paddingRight: number; borderRight: number } | null {
  const style = getComputedStyle(input)
  const width = rulerFor(style)
  const paddingRight = px(style.paddingRight)
  const room = input.clientWidth - px(style.paddingLeft) - paddingRight
  if (width(text) > room + 0.5) return null
  const count = moveCaret(text, Number.MAX_SAFE_INTEGER, 0)
  const widths: number[] = []
  for (let tail = 0; tail <= count; tail++) widths.push(tail === 0 ? 0 : width(text.slice(caretIndex(text, tail))))
  return { widths, paddingRight, borderRight: px(style.borderRightWidth) }
}

/**
 * 欄の中にカーソルの線を引く（tail が null なら消す）。欄を包む要素を足さずに済むよう、欄の背景に細い線を1本置く
 * （包むと、欄の幅を決めている指定が効かなくなる）
 */
export function drawFieldCaret(input: HTMLInputElement, text: string, tail: number | null): void {
  const m = tail === null ? null : measure(input, text)
  if (m === null || tail === null) {
    if (input.style.backgroundImage !== '') {
      input.style.backgroundImage = ''
      input.style.backgroundRepeat = ''
      input.style.backgroundSize = ''
      input.style.backgroundPosition = ''
    }
    return
  }
  const right = m.paddingRight + (m.widths[moveCaret(text, tail, 0)] ?? 0)
  input.style.backgroundImage = 'linear-gradient(var(--color-brand-600), var(--color-brand-600))'
  input.style.backgroundRepeat = 'no-repeat'
  input.style.backgroundSize = '2px 1.25rem'
  input.style.backgroundPosition = `right ${Math.max(right - 1, 0)}px center`
}

/** 欄の、画面の x の所にいちばん近いカーソルの位置（tail）。文字がはみ出しているときは null */
export function caretTailAtPoint(input: HTMLInputElement, text: string, clientX: number): number | null {
  const m = measure(input, text)
  if (m === null) return null
  const textRight = input.getBoundingClientRect().right - m.borderRight - m.paddingRight
  return nearestCaretTail(m.widths, textRight - clientX)
}
