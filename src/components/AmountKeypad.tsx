// スマホの金額・数値の欄で、端末のキーボードのかわりに出すキー（docs/plan.md 6章59）。
// iPhone の数字のキーボードには ＋−×÷ がなく、式を打てなかった（PCは欄に式を打てる。6章44）。
// 欄を押すとこのキーが出て、式を打つと答えを上に出し、「次へ」で答えを入れて次の欄へ進む（PCの Enter と同じ）。
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { type KeypadKey, typeKeypadKey } from '../domain/amount'

/** いまキーで打っている欄（AmountInput が、フォーカスを得たときに渡す。描くたびに新しい中身に入れかえる） */
export interface KeypadClient {
  input: HTMLInputElement
  /** 欄の名前（「借方1行目の金額」など） */
  label: string
  /** 欄にいま出ている文字（式・3桁区切りの数） */
  text: string
  /** 式の答え・知らせ（「＝ 120（次へで入れる）」など）。null は出さない */
  status: { text: string; alert?: boolean } | null
  /** 「次へ」のキーの文字 */
  enterLabel: string
  /** 欄の文字を入れかえる（打ったのと同じように読む） */
  type: (text: string) => void
  /** 「次へ」。受けなかったら false（欄を離れてキーを閉じる） */
  enter: () => boolean
}

/**
 * アプリのキーを使うか。2026-12-11 に iPhone で「2つ目の欄に打てない・数値が入らない」と報告があり、原因を調べ終えるまで止めている
 * （スマホは前と同じく端末の数字のキーボードに戻る。docs/plan.md 6章59）
 */
export const APP_KEYPAD_ENABLED = false

let client: KeypadClient | null = null
const listeners = new Set<() => void>()

/** キーで打つ欄を渡す（null で外す） */
export function setKeypadClient(next: KeypadClient | null): void {
  if (client === next) return
  client = next
  listeners.forEach((f) => f())
}

/** いまキーで打っている欄が input なら外す（ほかの欄に移ったあとに、前の欄が外してしまわないように） */
export function releaseKeypadClient(input: HTMLInputElement | null): void {
  if (client !== null && client.input === input) setKeypadClient(null)
}

function useKeypadClient(): KeypadClient | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => client,
    () => null,
  )
}

/** キーの並び（5列×4段）。電卓（スマホ）と同じ大きさ */
const KEYS: { key: KeypadKey | 'ENTER'; label: string; tone?: 'op' | 'sub' | 'enter' }[] = [
  { key: '7', label: '7' },
  { key: '8', label: '8' },
  { key: '9', label: '9' },
  { key: '÷', label: '÷', tone: 'op' },
  { key: 'BS', label: '⌫', tone: 'sub' },
  { key: '4', label: '4' },
  { key: '5', label: '5' },
  { key: '6', label: '6' },
  { key: '×', label: '×', tone: 'op' },
  { key: '(', label: '(', tone: 'sub' },
  { key: '1', label: '1' },
  { key: '2', label: '2' },
  { key: '3', label: '3' },
  { key: '−', label: '−', tone: 'op' },
  { key: ')', label: ')', tone: 'sub' },
  { key: '0', label: '0' },
  { key: '00', label: '00' },
  { key: '.', label: '.' },
  { key: '＋', label: '＋', tone: 'op' },
  { key: 'ENTER', label: '次へ', tone: 'enter' },
]

/** ⌫ をこの時間押し続けたら、欄をすべて消す */
const LONG_PRESS_MS = 500

/**
 * スマホの金額のキー。画面に1つだけ置く（Layout）。欄にフォーカスがあるあいだだけ、画面の下（「解答する」の帯の上）に出す。
 * キーを押しても欄からフォーカスを外さない（押し下げの既定の動きを止める）
 */
export function AmountKeypad() {
  const current = useKeypadClient()
  const panelRef = useRef<HTMLDivElement>(null)
  const [barHeight, setBarHeight] = useState(0)
  const longPress = useRef<{ timer: number; fired: boolean } | null>(null)
  const open = current !== null

  // 下の「解答する」などの帯の上に出す（帯が隠れないように。電卓と同じ）
  useEffect(() => {
    if (!open) return
    const measure = () => setBarHeight(document.querySelector<HTMLElement>('[data-action-bar]')?.offsetHeight ?? 0)
    measure()
    window.addEventListener('resize', measure)
    const timer = window.setInterval(measure, 500)
    return () => {
      window.removeEventListener('resize', measure)
      window.clearInterval(timer)
    }
  }, [open])

  // 出ているあいだはページの下に余白を足し、キーに隠れた欄までスクロールできるようにする
  useEffect(() => {
    if (!open) return
    const before = document.body.style.paddingBottom
    document.body.style.paddingBottom = '22rem'
    return () => {
      document.body.style.paddingBottom = before
    }
  }, [open])

  // 打っている欄がキーに隠れていたら、キーの上に見えるところまでだけスクロールする
  const input = current?.input ?? null
  useLayoutEffect(() => {
    if (!input || !panelRef.current) return
    const limit = panelRef.current.getBoundingClientRect().top - 8
    const over = input.getBoundingClientRect().bottom - limit
    if (over > 0) window.scrollBy({ top: over })
  }, [input, barHeight])

  if (!current) return null

  const press = (key: KeypadKey | 'ENTER') => {
    // 念のため、フォーカスが外れていたら欄に戻す（キーを押しても欄に打てるように）
    if (document.activeElement !== current.input) current.input.focus({ preventScroll: true })
    if (key === 'ENTER') {
      if (!current.enter()) current.input.blur()
      return
    }
    current.type(typeKeypadKey(current.text, key))
  }

  return createPortal(
    <div
      ref={panelRef}
      role="group"
      aria-label="金額を打つキー"
      style={{ bottom: barHeight }}
      // キーを押しても欄のフォーカスを外さない（外れると、キーが閉じてしまう）
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      className={`fixed inset-x-0 z-30 mx-auto max-w-md touch-manipulation select-none rounded-t-2xl border border-slate-200 bg-white px-3 pt-2 pb-2.5 shadow-[0_-4px_16px_rgba(15,23,42,0.15)] ${
        barHeight > 0 ? '' : 'pb-[calc(0.625rem+env(safe-area-inset-bottom))]'
      }`}
    >
      <div className="mb-1.5 flex min-h-9 items-center gap-2">
        <p className="min-w-0 flex-1 leading-tight" role="status" aria-live="polite">
          {/* 打っている数・式もここに出す（問題文の帯を開いたときなど、欄が隠れても見えるように） */}
          <span className="block truncate text-xs text-slate-500">
            {current.label}
            {current.text !== '' && (
              <>
                ：<b className="text-sm text-slate-800 tabular-nums">{current.text}</b>
              </>
            )}
          </span>
          {current.status ? (
            <b className={`block truncate text-sm tabular-nums ${current.status.alert ? 'text-rose-700' : 'text-slate-800'}`}>{current.status.text}</b>
          ) : (
            <span className="block truncate text-xs text-slate-400">＋−×÷ で式も打てます（⌫ 長押しで全部消す）</span>
          )}
        </p>
        <button type="button" onClick={() => current.input.blur()} className="h-8 shrink-0 rounded-lg bg-slate-100 px-3 text-sm">
          閉じる
        </button>
      </div>
      <div className="grid grid-cols-5 gap-1.5">
        {KEYS.map(({ key, label, tone }) => (
          <button
            key={key}
            type="button"
            aria-label={key === 'BS' ? '1文字消す（長押しで全部消す）' : key === 'ENTER' ? current.enterLabel : undefined}
            onPointerDown={() => {
              if (key !== 'BS') return
              const state = {
                fired: false,
                timer: window.setTimeout(() => {
                  state.fired = true
                  current.type('')
                }, LONG_PRESS_MS),
              }
              longPress.current = state
            }}
            onPointerUp={() => {
              if (longPress.current) window.clearTimeout(longPress.current.timer)
            }}
            onPointerLeave={() => {
              if (longPress.current) window.clearTimeout(longPress.current.timer)
            }}
            onClick={() => {
              if (key === 'BS' && longPress.current?.fired) {
                longPress.current = null
                return
              }
              press(key)
            }}
            className={`h-11 rounded-lg font-bold tabular-nums active:scale-95 ${
              tone === 'enter'
                ? 'bg-brand-700 text-base text-white'
                : tone === 'op'
                  ? 'bg-brand-600 text-xl text-white'
                  : tone === 'sub'
                    ? 'bg-slate-200 text-xl text-slate-700'
                    : 'border border-slate-300 bg-white text-xl text-slate-800'
            }`}
          >
            {key === 'ENTER' ? current.enterLabel : label}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  )
}
