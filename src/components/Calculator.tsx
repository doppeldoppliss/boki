import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { type CalcKey, type CalcOp, displayOf, initialCalc, pressKey } from '../domain/calculator'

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
function useWideScreen(): boolean {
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

/** 大きさを変えるためにつかむ角（tl＝左上、tr＝右上、bl＝左下、br＝右下） */
type Corner = 'tl' | 'tr' | 'bl' | 'br'

const CORNERS: { corner: Corner; className: string }[] = [
  { corner: 'tl', className: 'left-0 top-0 cursor-nwse-resize' },
  { corner: 'tr', className: 'right-0 top-0 cursor-nesw-resize' },
  { corner: 'bl', className: 'left-0 bottom-0 cursor-nesw-resize' },
  { corner: 'br', className: 'right-0 bottom-0 cursor-nwse-resize' },
]

/** 角の印（細い2本線）。角の向きに合わせて回す */
const CORNER_ROTATE: Record<Corner, string> = { br: '', bl: 'rotate-90', tl: 'rotate-180', tr: '-rotate-90' }

/** 電卓の窓の位置（左上）と幅。null は「まだ置いていない（右下に出す）」 */
interface CalcBox {
  x: number
  y: number
  width: number
}

/** 解いている画面の見出しに置く「電卓」ボタン。押すと電卓が出る（スマホは画面の下、PCは動かせる窓）。値と位置は閉じても残る */
export function CalculatorButton() {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState(initialCalc)
  const wide = useWideScreen()
  const [box, setBox] = useState<CalcBox | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  /** ドラッグ中の情報（見出しで動かす／四隅の角で大きさを変える） */
  const drag = useRef<{
    mode: 'move' | Corner
    startX: number
    startY: number
    from: CalcBox
    fromHeight: number
  } | null>(null)

  // 上の角で大きさを変えているときは、下の辺の位置を保つ（高さは幅で決まるので、描いたあとで合わせる）
  useLayoutEffect(() => {
    const d = drag.current
    if (!open || !wide || box === null || !panelRef.current || !d || d.mode === 'move' || d.mode[0] !== 't') return
    const h = panelRef.current.offsetHeight
    const y = clamp(d.from.y + d.fromHeight - h, EDGE, window.innerHeight - h - EDGE)
    if (y !== box.y) setBox({ ...box, y })
  }, [open, wide, box])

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

  const startDrag = (mode: 'move' | Corner) => (e: React.PointerEvent<HTMLElement>) => {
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
      // つかんだ角を外へ引けば大きく、内へ押せば小さくなる。横と縦のうち大きく動かしたほうで決める
      // （縦の動きは、電卓の縦横の比で幅に直す）。つかんだ角の反対の角は動かさない
      const left = d.mode[1] === 'l'
      const top = d.mode[0] === 't'
      const byX = left ? -dx : dx
      const byY = ((top ? -dy : dy) * d.from.width) / d.fromHeight
      const delta = Math.abs(byX) >= Math.abs(byY) ? byX : byY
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
  /** −・＋ボタンで大きさを変える（右下の角を保ったまま広げ、画面からはみ出さないようにする） */
  const resizeBy = (delta: number) => {
    setBox((b) => {
      if (!b) return b
      const screenWidth = document.documentElement.clientWidth
      const width = clamp(b.width + delta, MIN_WIDTH, Math.min(MAX_WIDTH, screenWidth - EDGE * 2))
      return { ...b, width, x: clamp(b.x - (width - b.width), EDGE, screenWidth - width - EDGE) }
    })
  }
  // PCではキーの高さと文字を幅に合わせる（4列、すき間8px、左右の余白12pxずつ）
  const columnWidth = ((box?.width ?? DEFAULT_WIDTH) - 24 - 24) / 4
  const keyHeight = clamp(Math.round(columnWidth * 0.68), 32, 64)

  // 開いているあいだはページの下に余白を足し、電卓に隠れた答えの欄までスクロールできるようにする（スマホだけ）
  useEffect(() => {
    if (!open || wide) return
    const before = document.body.style.paddingBottom
    document.body.style.paddingBottom = '24rem'
    return () => {
      document.body.style.paddingBottom = before
    }
  }, [open, wide])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      // 答えの入力欄に打っているときは、電卓に取らない
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      if (e.key === 'Escape') {
        setOpen(false)
        return
      }
      const key = keyFromKeyboard(e)
      if (key === null || e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      setState((s) => pressKey(s, key))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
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
                : undefined
            }
            className={
              wide
                ? 'fixed z-30 rounded-2xl border border-slate-200 bg-white p-3 shadow-[0_4px_24px_rgba(15,23,42,0.25)]'
                : 'fixed inset-x-0 bottom-0 z-30 mx-auto max-w-md rounded-t-2xl border border-slate-200 bg-white p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgba(15,23,42,0.15)]'
            }
          >
            <div
              className={`mb-2 flex items-center justify-between ${wide ? 'cursor-move touch-none select-none' : ''}`}
              onPointerDown={wide ? startDrag('move') : undefined}
              onPointerMove={wide ? onDragMove : undefined}
              onPointerUp={wide ? endDrag : undefined}
              onPointerCancel={wide ? endDrag : undefined}
              title={wide ? 'ここをつかんで動かせます' : undefined}
            >
              <span className="text-sm font-bold text-slate-600">
                電卓
                {wide && (box?.width ?? DEFAULT_WIDTH) >= 300 && (
                  <span className="ml-2 text-xs font-normal text-slate-400">つかんで移動</span>
                )}
              </span>
              <span className="flex items-center gap-1">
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
                <button type="button" onClick={() => setOpen(false)} className="h-9 rounded-lg bg-slate-100 px-4 text-sm">
                  閉じる
                </button>
              </span>
            </div>
            <div
              className="mb-2 flex items-center justify-end gap-2 rounded-lg bg-slate-100 px-3"
              style={{ height: wide ? Math.round(keyHeight * 1.15) : 56 }}
            >
              <span className="w-5 text-center text-lg text-slate-500" aria-label={state.op ? `演算 ${OP_LABEL[state.op]}` : undefined}>
                {state.op ? OP_LABEL[state.op] : ''}
              </span>
              <output
                aria-live="polite"
                className="min-w-0 flex-1 truncate text-right text-3xl font-bold tabular-nums text-slate-800"
                style={wide ? { fontSize: Math.round(keyHeight * 0.6) } : undefined}
              >
                {displayOf(state)}
              </output>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {KEYS.map(({ key, label, tall, tone }) => (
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
                  className={`rounded-lg text-xl font-bold tabular-nums active:scale-95 ${tall ? 'row-span-2 h-full' : 'h-12'} ${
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
            {/* 四隅のどこをつかんでも大きさを変えられる（つかんだ角の反対の角は動かない）。
                見出しのボタンにかからないよう、つかむ所は角の小さな範囲にする */}
            {wide &&
              CORNERS.map(({ corner, className }) => (
                <div
                  key={corner}
                  role="separator"
                  aria-label="電卓の大きさを変える"
                  title="ドラッグで大きさを変えられます"
                  onPointerDown={startDrag(corner)}
                  onPointerMove={onDragMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  className={`absolute flex h-4 w-4 touch-none items-center justify-center text-slate-400 hover:text-brand-600 ${className}`}
                >
                  <svg viewBox="0 0 10 10" className={`h-2.5 w-2.5 ${CORNER_ROTATE[corner]}`} aria-hidden="true">
                    <path d="M9 1 L1 9 M9 5 L5 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </div>
              ))}
          </div>,
          document.body,
        )}
    </>
  )
}
