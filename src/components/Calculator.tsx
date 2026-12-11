import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { type CalcKey, type CalcOp, displayOf, initialCalc, pressKey, takesEnter } from '../domain/calculator'
import { loadUiPref, saveUiPref } from '../storage/uiPrefs'
import { setBottomSpace } from './bottomSpace'
import { anyLayerOpen, keepFocus } from './keyLayers'

const OP_LABEL: Record<CalcOp, string> = {
  '+': '＋',
  '-': '−',
  '*': '×',
  '/': '÷',
}

/** キーの並び（4列）。＝ は2段ぶんの高さ */
const KEYS: {
  key: CalcKey
  label: string
  tall?: boolean
  tone?: 'op' | 'sub'
}[] = [
  { key: 'C', label: 'C', tone: 'sub' },
  { key: 'BS', label: '⌫', tone: 'sub' },
  { key: '/', label: '÷', tone: 'op' },
  { key: '*', label: '×', tone: 'op' },
  { key: '7', label: '7' },
  { key: '8', label: '8' },
  { key: '9', label: '9' },
  { key: '-', label: '−', tone: 'op' },
  { key: '4', label: '4' },
  { key: '5', label: '5' },
  { key: '6', label: '6' },
  { key: '+', label: '＋', tone: 'op' },
  { key: '1', label: '1' },
  { key: '2', label: '2' },
  { key: '3', label: '3' },
  { key: '=', label: '＝', tall: true, tone: 'op' },
  { key: '0', label: '0' },
  { key: '00', label: '00' },
  { key: '.', label: '.' },
]

/**
 * スマホのキーの並び（5列×4段）。画面の下を占める高さを減らし、問題文と答えの欄を見えるところに残す
 * （4列×5段だと画面の約6割をふさいでいた。docs/plan.md 6章47）。＝ は2段ぶんの高さ
 */
const MOBILE_KEYS: typeof KEYS = [
  { key: '7', label: '7' },
  { key: '8', label: '8' },
  { key: '9', label: '9' },
  { key: '/', label: '÷', tone: 'op' },
  { key: 'C', label: 'C', tone: 'sub' },
  { key: '4', label: '4' },
  { key: '5', label: '5' },
  { key: '6', label: '6' },
  { key: '*', label: '×', tone: 'op' },
  { key: 'BS', label: '⌫', tone: 'sub' },
  { key: '1', label: '1' },
  { key: '2', label: '2' },
  { key: '3', label: '3' },
  { key: '-', label: '−', tone: 'op' },
  { key: '=', label: '＝', tall: true, tone: 'op' },
  { key: '0', label: '0' },
  { key: '00', label: '00' },
  { key: '.', label: '.' },
  { key: '+', label: '＋', tone: 'op' },
]

/** PCのキーボードから打つときの対応 */
function keyFromKeyboard(e: KeyboardEvent): CalcKey | null {
  if (/^[0-9]$/.test(e.key)) return e.key as CalcKey
  switch (e.key) {
    case '.':
    case '+':
    case '-':
    case '*':
    case '/':
    case '=':
      return e.key
    case 'Enter':
      return '='
    case 'Backspace':
      return 'BS'
    case 'Delete':
    case 'c':
    case 'C':
      return 'C'
    default:
      return null
  }
}

/** PC（幅768px以上）の電卓の幅の範囲と、はじめの幅 */
const MIN_WIDTH = 220
const MAX_WIDTH = 480
const DEFAULT_WIDTH = 300
/** −・＋ボタン1回で変える幅 */
const SIZE_STEP = 60
/** 画面の端から離す余白 */
const EDGE = 8

/** 幅768px以上（PC・タブレット）かどうか。電卓を、動かせる・大きさを変えられる窓にする */
export function useWideScreen(): boolean {
  const query = '(min-width: 768px)'
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mql = window.matchMedia(query)
    const onChange = () => setWide(mql.matches)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [])
  return wide
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

/**
 * 大きさを変えるためにつかむ所。h は横の向き（-1＝左の辺、1＝右の辺、0＝横には動かさない）、v は縦の向き（-1＝上、1＝下）。
 * 角は両方、辺は片方だけ。つかんだ所の反対側は動かさない
 */
interface Grip {
  key: string
  h: -1 | 0 | 1
  v: -1 | 0 | 1
  className: string
  /** 角の印（細い2本線）の向き。辺には印を出さない */
  rotate?: string
}

// 角は窓の外側に少しはみ出させて、キーを押す場所とぶつからないようにする（指で触る端末では広くする）
const CORNER = 'h-7 w-7 pointer-coarse:h-11 pointer-coarse:w-11'
const GRIPS: Grip[] = [
  { key: 'tl', h: -1, v: -1, className: `${CORNER} -left-2.5 -top-2.5 cursor-nwse-resize`, rotate: 'rotate-180' },
  { key: 'tr', h: 1, v: -1, className: `${CORNER} -right-2.5 -top-2.5 cursor-nesw-resize`, rotate: '-rotate-90' },
  { key: 'bl', h: -1, v: 1, className: `${CORNER} -left-2.5 -bottom-2.5 cursor-nesw-resize`, rotate: 'rotate-90' },
  { key: 'br', h: 1, v: 1, className: `${CORNER} -right-2.5 -bottom-2.5 cursor-nwse-resize`, rotate: '' },
  { key: 'l', h: -1, v: 0, className: 'inset-y-5 -left-1.5 w-3 cursor-ew-resize' },
  { key: 'r', h: 1, v: 0, className: 'inset-y-5 -right-1.5 w-3 cursor-ew-resize' },
  { key: 't', h: 0, v: -1, className: 'inset-x-5 -top-1.5 h-3 cursor-ns-resize' },
  { key: 'b', h: 0, v: 1, className: 'inset-x-5 -bottom-1.5 h-3 cursor-ns-resize' },
]

/** 勘定科目を選ぶ欄が開いているか（開いているあいだは、キーをその欄にゆずる） */
function pickerOpen(): boolean {
  return document.querySelector('[data-account-picker]') !== null
}

/** 答えを入れられる欄か（スマホでアプリのキーで打つ欄は readonly だが、答えを入れる欄。docs/plan.md 6章59） */
function isOpenInput(el: HTMLInputElement): boolean {
  return !el.readOnly || el.dataset.keypad !== undefined
}

/** 答えの数字の欄か（金額などを入れる欄。採点後の読み取り専用の欄はのぞく） */
function isAmountInput(el: EventTarget | null): el is HTMLInputElement {
  return el instanceof HTMLInputElement && el.dataset.amount !== undefined && isOpenInput(el)
}

/**
 * スマホで電卓を開いているか。開いているあいだは、答えの欄を押してもスマホのキーボードを出さず（欄は「入れる先」を選ぶだけ）、
 * 電卓をキーボードの代わりに使う（電卓とキーボードを行き来しなくてよいように。2026-12-08 本人の希望。docs/plan.md 6章45）
 */
let keypadMode = false
const keypadListeners = new Set<() => void>()
function setKeypadMode(on: boolean): void {
  if (keypadMode === on) return
  keypadMode = on
  keypadListeners.forEach((f) => f())
}
/** 答えの欄が、スマホのキーボードの代わりに電卓を使っているあいだ true（AmountInput が使う） */
export function useCalculatorKeypad(): boolean {
  return useSyncExternalStore(
    (listener) => {
      keypadListeners.add(listener)
      return () => keypadListeners.delete(listener)
    },
    () => keypadMode,
    () => false,
  )
}

/** from より後ろ（画面の並び順）で、まだ何も入っていない答えの欄 */
function nextEmptyAmountInput(from: HTMLInputElement): HTMLInputElement | null {
  const all = [...document.querySelectorAll<HTMLInputElement>('input[data-amount]')].filter(isOpenInput)
  const index = all.indexOf(from)
  return all.slice(index + 1).find((el) => el.value === '') ?? null
}

/** 最後にさわった数字の入力欄（「欄に入れる」の入れ先） */
let lastAmountInput: HTMLInputElement | null = null
const targetListeners = new Set<() => void>()
if (typeof document !== 'undefined') {
  document.addEventListener('focusin', (e) => {
    if (!isAmountInput(e.target)) return
    lastAmountInput = e.target
    targetListeners.forEach((f) => f())
  })
}

/** 「欄に入れる」の入れ先（いまフォーカスのある欄。なければ最後にさわった欄）。電卓に入れ先の名前を出すのに使う */
function useFillTarget(open: boolean): HTMLInputElement | null {
  const [target, setTarget] = useState<HTMLInputElement | null>(null)
  useEffect(() => {
    if (!open) return
    const update = () => setTarget(lastAmountInput?.isConnected && isOpenInput(lastAmountInput) ? lastAmountInput : null)
    update()
    targetListeners.add(update)
    // 次の問題に移って欄がなくなった・採点で読み取り専用になったときにも合わせる
    const timer = window.setInterval(update, 500)
    return () => {
      targetListeners.delete(update)
      window.clearInterval(timer)
    }
  }, [open])
  return target
}

/** 入れ先の欄の名前（「借方1行目の金額」など） */
function targetName(input: HTMLInputElement): string {
  return (input.getAttribute('aria-label') ?? '答えの欄').replace(/（まちがい）$/, '')
}

/** React が管理する入力欄に、打ったのと同じように値を入れる */
function fillInput(input: HTMLInputElement, text: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, text)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

/** 電卓の窓の位置（左上）と幅。null は「まだ置いていない（右下に出す）」 */
interface CalcBox {
  x: number
  y: number
  width: number
}

/**
 * 解いている画面の見出しに置く「電卓」ボタン。押すと電卓が出る（スマホは画面の下、PCは動かせる窓）。値と位置は閉じても残る。
 * resetKey が変わったら値を消す（一問一答で次の問題に移ったとき。開いているかどうかと位置はそのまま。docs/plan.md 6章43）
 */
export function CalculatorButton({ onOpen, resetKey }: { onOpen?: () => void; resetKey?: string } = {}) {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState(initialCalc)
  const [shownKey, setShownKey] = useState(resetKey)
  if (resetKey !== shownKey) {
    setShownKey(resetKey)
    setState(initialCalc)
  }
  const stateRef = useRef(state)
  stateRef.current = state
  const wide = useWideScreen()
  // 前に置いた位置と大きさで開く（画面の外に出ないように、開いたときに直す）
  const [box, setBox] = useState<CalcBox | null>(() => loadUiPref('calcBox'))
  const panelRef = useRef<HTMLDivElement>(null)
  /** ドラッグ中の情報（見出しで動かす／角・辺で大きさを変える） */
  const drag = useRef<{
    mode: 'move' | Grip
    startX: number
    startY: number
    from: CalcBox
    fromHeight: number
  } | null>(null)
  // スマホでは、下の「解答する」などの帯の上に出す（電卓を開いたまま採点できるように）
  const [barHeight, setBarHeight] = useState(0)

  // 上の角・辺で大きさを変えているときは、下の辺の位置を保つ（高さは幅で決まるので、描いたあとで合わせる）
  useLayoutEffect(() => {
    const d = drag.current
    if (!open || !wide || box === null || !panelRef.current || !d || d.mode === 'move' || d.mode.v !== -1) return
    const h = panelRef.current.offsetHeight
    const y = clamp(d.from.y + d.fromHeight - h, EDGE, window.innerHeight - h - EDGE)
    if (y !== box.y) setBox({ ...box, y })
  }, [open, wide, box])

  // 前に置いた位置が、いまの画面からはみ出していたら中に戻す
  useLayoutEffect(() => {
    if (!open || !wide || box === null || !panelRef.current) return
    const screenWidth = document.documentElement.clientWidth
    const width = clamp(box.width, MIN_WIDTH, Math.min(MAX_WIDTH, screenWidth - EDGE * 2))
    const x = clamp(box.x, EDGE, screenWidth - width - EDGE)
    const y = clamp(box.y, EDGE, window.innerHeight - panelRef.current.offsetHeight - EDGE)
    if (width !== box.width || x !== box.x || y !== box.y) setBox({ x, y, width })
    // 開いたときだけ確かめる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, wide])

  useEffect(() => {
    if (!open || wide) return
    const measure = () => setBarHeight(document.querySelector<HTMLElement>('[data-action-bar]')?.offsetHeight ?? 0)
    measure()
    window.addEventListener('resize', measure)
    const timer = window.setInterval(measure, 500)
    return () => {
      window.removeEventListener('resize', measure)
      window.clearInterval(timer)
    }
  }, [open, wide])

  // 大きくして下にはみ出したら、上にずらして画面の中に収める
  useLayoutEffect(() => {
    if (!open || !wide || box === null || !panelRef.current) return
    const h = panelRef.current.offsetHeight
    const maxY = Math.max(EDGE, window.innerHeight - h - EDGE)
    if (box.y > maxY) setBox({ ...box, y: maxY })
  }, [open, wide, box])

  // PCで初めて開いたときは、画面の右下に置く
  useLayoutEffect(() => {
    if (!open || !wide || box !== null || !panelRef.current) return
    const h = panelRef.current.offsetHeight
    setBox({
      x: document.documentElement.clientWidth - DEFAULT_WIDTH - EDGE * 2,
      y: window.innerHeight - h - EDGE * 2,
      width: DEFAULT_WIDTH,
    })
  }, [open, wide, box])

  // 窓の大きさが変わったら、電卓が画面の外に出ないように戻す
  useEffect(() => {
    if (!open || !wide) return
    const onResize = () => {
      setBox((b) => {
        if (!b || !panelRef.current) return b
        const h = panelRef.current.offsetHeight
        return {
          ...b,
          x: clamp(b.x, EDGE, document.documentElement.clientWidth - b.width - EDGE),
          y: clamp(b.y, EDGE, window.innerHeight - h - EDGE),
        }
      })
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [open, wide])

  const startDrag = (mode: 'move' | Grip) => (e: React.PointerEvent<HTMLElement>) => {
    if (!box || e.button !== 0 || !panelRef.current) return
    // 見出しの「閉じる」などのボタンを押したときは動かさない
    if (mode === 'move' && (e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { mode, startX: e.clientX, startY: e.clientY, from: box, fromHeight: panelRef.current.offsetHeight }
  }
  const onDragMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current
    if (!d || !panelRef.current) return
    const dx = e.clientX - d.startX
    const dy = e.clientY - d.startY
    const h = panelRef.current.offsetHeight
    if (d.mode === 'move') {
      setBox({
        ...d.from,
        x: clamp(d.from.x + dx, EDGE, document.documentElement.clientWidth - d.from.width - EDGE),
        y: clamp(d.from.y + dy, EDGE, window.innerHeight - h - EDGE),
      })
    } else {
      // つかんだ角・辺を外へ引けば大きく、内へ押せば小さくなる。横と縦のうち大きく動かしたほうで決める
      // （縦の動きは、電卓の縦横の比で幅に直す）。つかんだ所の反対側は動かさない
      const { h: hv, v: vv } = d.mode
      const left = hv === -1
      const byX = hv * dx
      const byY = (vv * dy * d.from.width) / d.fromHeight
      const delta = hv === 0 ? byY : vv === 0 ? byX : Math.abs(byX) >= Math.abs(byY) ? byX : byY
      const screenWidth = document.documentElement.clientWidth
      const width = clamp(d.from.width + delta, MIN_WIDTH, Math.min(MAX_WIDTH, screenWidth - EDGE * 2))
      const x = left ? d.from.x + d.from.width - width : d.from.x
      // 画面の端にあって広げられないときは、内側にずらして広げる
      setBox({ ...d.from, width, x: clamp(x, EDGE, screenWidth - width - EDGE) })
    }
  }
  const endDrag = () => {
    drag.current = null
  }
  // 置いた位置と大きさは覚えておき、次に開いたとき（次の問題・模試の画面でも）同じところに出す
  useEffect(() => {
    if (!box || drag.current) return
    const t = window.setTimeout(() => saveUiPref('calcBox', box), 300)
    return () => window.clearTimeout(t)
  }, [box])
  /** −・＋ボタンで大きさを変える（右下の角を保ったまま広げ、画面からはみ出さないようにする） */
  const resizeBy = (delta: number) => {
    setBox((b) => {
      if (!b) return b
      const screenWidth = document.documentElement.clientWidth
      const width = clamp(b.width + delta, MIN_WIDTH, Math.min(MAX_WIDTH, screenWidth - EDGE * 2))
      return { ...b, width, x: clamp(b.x - (width - b.width), EDGE, screenWidth - width - EDGE) }
    })
  }
  /**
   * 表示している答えが整数なら、フォーカスのある（なければ最後にさわった）数字の欄に入れる。
   * マイナスなら符号を外して入れる（答えはすべて0以上。マイナスだったことは電卓の表示で見える。答えの欄の式と同じ。docs/plan.md 6章44）
   */
  const fillTarget = useFillTarget(open)
  const displayed = displayOf(state).replace(/,/g, '').replace(/^[-−]/, '')
  const fillable = /^\d+$/.test(displayed)
  const fillLast = () => {
    const input = fillTarget
    if (!fillable || !input || !input.isConnected || !isOpenInput(input)) return
    fillInput(input, displayed)
    // 入れた欄を一瞬光らせる。PCでは、その欄にフォーカスを置いたままにする（続けて Enter で次の欄へ進める）。
    // スマホでは、フォーカスを移すとキーボードが出て電卓が隠れるので移さない
    input.animate?.([{ boxShadow: '0 0 0 4px rgba(13, 148, 136, 0.7)' }, { boxShadow: '0 0 0 0 rgba(13, 148, 136, 0)' }], { duration: 900 })
    if (wide) {
      input.focus({ preventScroll: true })
      return
    }
    // スマホ：電卓をキーボードの代わりにしているので、続けて次の数を打てるよう表示を0にもどし、
    // 入れる先を次の空いている欄に移す（欄を押し直さなくてよいように）
    setState(initialCalc)
    const next = nextEmptyAmountInput(input)
    if (next) {
      lastAmountInput = next
      targetListeners.forEach((f) => f())
    }
  }
  // PCではキーの高さと文字を幅に合わせる（4列、すき間8px、左右の余白12pxずつ）
  const columnWidth = ((box?.width ?? DEFAULT_WIDTH) - 24 - 24) / 4
  const keyHeight = clamp(Math.round(columnWidth * 0.68), 32, 64)

  // スマホで開いているあいだは、答えの欄でスマホのキーボードを出さない（電卓をキーボードの代わりにする）。
  // 開いたときにキーボードが出ていれば閉じる（入れる先はその欄のまま）
  useEffect(() => {
    const on = open && !wide
    setKeypadMode(on)
    if (on && isAmountInput(document.activeElement)) document.activeElement.blur()
    return () => setKeypadMode(false)
  }, [open, wide])

  // 開いているあいだはページの下に余白を足し、電卓に隠れた答えの欄までスクロールできるようにする（スマホだけ）
  useEffect(() => {
    if (!open || wide) return
    setBottomSpace('calculator', 24)
    return () => setBottomSpace('calculator', null)
  }, [open, wide])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
      // 勘定科目を選ぶ欄が開いているあいだは、キー（Esc・数字）をその欄にゆずる
      if (pickerOpen()) return
      // Esc は、模試の確認ダイアログなどが開いているあいだはそちらにゆずる。答えの欄に入力中でも電卓を閉じる
      if (e.key === 'Escape') {
        if (!anyLayerOpen()) setOpen(false)
        return
      }
      // 答えの入力欄に打っているときは、電卓に取らない
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return
      // 向き（借方/貸方、益/損）のボタンにいるときの 1・2 は、向きを選ぶキーにゆずる（directionKeys.ts）
      if ((e.key === '1' || e.key === '2') && target?.closest('[data-direction-buttons]')) return
      const key = keyFromKeyboard(e)
      if (key === null) return
      // Enter は、計算の途中（演算を押して「＝」の前）だけ「＝」にする。それ以外は画面の操作
      // （解答する・次の問題へ）にゆずる（電卓を開いたままでも Enter で次へ進めるように）
      if (e.key === 'Enter' && !takesEnter(stateRef.current)) return
      // 電卓の外のボタン・リンクにいるときの Enter は、そのボタンを押す操作に残す（「解答する」「次の問題へ」など）
      const insidePanel = target !== null && panelRef.current?.contains(target) === true
      if (key === '=' && e.key === 'Enter' && target?.closest('button, a, [role="button"]') && !insidePanel) return
      e.preventDefault()
      setState((s) => pressKey(s, key))
    }
    // 画面のショートカット（Enter で解答する など）より先に受ける
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])

  return (
    <>
      <button
        type="button"
        // マウスで押してもフォーカスを残さない（残ると、次の Enter で電卓が開け閉めされ、「次の問題へ」に進めない）
        onMouseDown={keepFocus}
        onClick={() => {
          if (!open) onOpen?.()
          setOpen(!open)
        }}
        aria-expanded={open}
        className={`h-10 shrink-0 rounded-lg border px-3 ${open ? 'border-brand-700 bg-brand-50 text-brand-800' : 'border-slate-300 bg-white text-brand-700'}`}
      >
        電卓
      </button>
      {open &&
        // 見出し（backdrop-filter つき）の中に置くと fixed の基準がずれるので、body の直下に出す
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label="電卓"
            style={
              wide
                ? box
                  ? { left: box.x, top: box.y, width: box.width }
                  : {
                      right: EDGE * 2,
                      bottom: EDGE * 2,
                      width: DEFAULT_WIDTH,
                      visibility: 'hidden',
                    }
                : { bottom: barHeight }
            }
            // PCでは、電卓のボタンを押してもフォーカスを移さない。答えの欄にいればそこに残り（「欄に入れる」がその欄に入れられる）、
            // 電卓のボタンにフォーカスが残って Enter でそのボタンがもう一度押される（「次の問題へ」に進めない）こともなくなる
            onMouseDown={(e) => {
              if (wide && (e.target as HTMLElement).closest('button')) e.preventDefault()
            }}
            className={
              wide
                ? 'group fixed z-30 rounded-2xl border border-slate-200 bg-white p-3 shadow-[0_4px_24px_rgba(15,23,42,0.25)]'
                : `fixed inset-x-0 z-30 mx-auto max-w-md rounded-t-2xl border border-slate-200 bg-white px-3 pt-2 pb-2.5 shadow-[0_-4px_16px_rgba(15,23,42,0.15)] ${
                    barHeight > 0 ? '' : 'pb-[calc(0.625rem+env(safe-area-inset-bottom))]'
                  }`
            }
          >
            {/* 四隅の角と上下左右の辺をつかんで大きさを変えられる（つかんだ所の反対側は動かない）。
                キーや見出しのボタンが上に重なるよう、先に置く */}
            {wide &&
              GRIPS.map((grip) => (
                <div
                  key={grip.key}
                  aria-hidden="true"
                  title="ドラッグで大きさを変えられます"
                  onPointerDown={startDrag(grip)}
                  onPointerMove={onDragMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  className={`absolute flex touch-none items-center justify-center text-slate-300 group-hover:text-brand-600 hover:text-brand-800 ${grip.className}`}
                >
                  {grip.rotate !== undefined && (
                    <svg viewBox="0 0 10 10" className={`h-3 w-3 ${grip.rotate}`} aria-hidden="true">
                      <path d="M9 1 L1 9 M9 5 L5 9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    </svg>
                  )}
                </div>
              ))}
            <div
              className={`relative flex items-center justify-between gap-1 ${wide ? 'mb-2 cursor-move touch-none select-none' : 'mb-1.5'}`}
              onPointerDown={wide ? startDrag('move') : undefined}
              onPointerMove={wide ? onDragMove : undefined}
              onPointerUp={wide ? endDrag : undefined}
              onPointerCancel={wide ? endDrag : undefined}
              title={wide ? 'ここをつかんで動かせます。角や辺をつかむと大きさを変えられます' : undefined}
            >
              <span className="min-w-0 text-sm font-bold text-slate-600">
                電卓
                {wide && (box?.width ?? DEFAULT_WIDTH) >= 340 && (
                  <span className="ml-2 text-xs font-normal text-slate-500">つかんで移動</span>
                )}
              </span>
              <span className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={fillLast}
                  disabled={!fillable || !fillTarget}
                  title={fillTarget ? `表示している数を「${targetName(fillTarget)}」に入れます` : '先に答えの欄を押してください'}
                  className={`shrink-0 rounded-lg bg-brand-50 px-2 text-xs font-bold text-brand-800 disabled:text-slate-300 ${wide ? 'h-9' : 'h-8 px-3'}`}
                >
                  欄に入れる
                </button>
                {wide && (
                  <>
                    <button
                      type="button"
                      onClick={() => resizeBy(-SIZE_STEP)}
                      disabled={(box?.width ?? DEFAULT_WIDTH) <= MIN_WIDTH}
                      aria-label="電卓を小さくする"
                      className="h-9 w-9 rounded-lg bg-slate-100 text-lg leading-none text-slate-700 disabled:text-slate-300"
                    >
                      −
                    </button>
                    <button
                      type="button"
                      onClick={() => resizeBy(SIZE_STEP)}
                      disabled={(box?.width ?? DEFAULT_WIDTH) >= MAX_WIDTH}
                      aria-label="電卓を大きくする"
                      className="h-9 w-9 rounded-lg bg-slate-100 text-lg leading-none text-slate-700 disabled:text-slate-300"
                    >
                      ＋
                    </button>
                  </>
                )}
                <button type="button" onClick={() => setOpen(false)} className={`shrink-0 rounded-lg bg-slate-100 px-3 text-sm ${wide ? 'h-9' : 'h-8'}`}>
                  閉じる
                </button>
              </span>
            </div>
            <div
              className={`relative flex items-center justify-end gap-2 rounded-lg bg-slate-100 px-3 ${wide ? 'mb-2' : 'mb-1.5'}`}
              style={{ height: wide ? Math.round(keyHeight * 1.15) : 44 }}
            >
              {/* スマホでは、入れる先を表示の欄の左に小さく出す（1行ぶんの高さを減らすため） */}
              {!wide && (
                <span className="min-w-0 flex-1 truncate text-[11px] leading-tight text-slate-500">
                  {fillTarget ? (
                    <>
                      入れる先
                      <b className="block truncate text-slate-700">{targetName(fillTarget)}</b>
                    </>
                  ) : (
                    '答えの欄を押すと、そこに入れられます'
                  )}
                </span>
              )}
              <span className="w-5 shrink-0 text-center text-lg text-slate-500" aria-label={state.op ? `演算 ${OP_LABEL[state.op]}` : undefined}>
                {state.op ? OP_LABEL[state.op] : ''}
              </span>
              <output
                aria-live="polite"
                className={`min-w-0 truncate text-right font-bold tabular-nums text-slate-800 ${wide ? 'flex-1 text-3xl' : 'shrink-0 text-2xl'}`}
                style={wide ? { fontSize: Math.round(keyHeight * 0.6) } : undefined}
              >
                {displayOf(state)}
              </output>
            </div>
            {/* 「欄に入れる」の入れ先（PC） */}
            {wide && (
              <p className="relative mb-2 truncate text-xs text-slate-500">
                {fillTarget ? (
                  <>
                    入れる先：<b className="text-slate-700">{targetName(fillTarget)}</b>
                  </>
                ) : (
                  '答えの欄を押すと、「欄に入れる」でそこに入れられます'
                )}
              </p>
            )}
            <div className={`relative grid ${wide ? 'grid-cols-4 gap-2' : 'grid-cols-5 gap-1.5'}`}>
              {(wide ? KEYS : MOBILE_KEYS).map(({ key, label, tall, tone }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setState((s) => pressKey(s, key))}
                  aria-label={key === 'BS' ? '1けた消す' : key === 'C' ? 'すべて消す' : undefined}
                  style={
                    wide && !tall
                      ? {
                          height: keyHeight,
                          fontSize: Math.round(keyHeight * 0.42),
                        }
                      : wide
                        ? { fontSize: Math.round(keyHeight * 0.42) }
                        : undefined
                  }
                  className={`rounded-lg text-xl font-bold tabular-nums active:scale-95 ${tall ? 'row-span-2 h-full' : wide ? 'h-12' : 'h-11'} ${
                    tone === 'op'
                      ? 'bg-brand-600 text-white'
                      : tone === 'sub'
                        ? 'bg-slate-200 text-slate-700'
                        : 'border border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
