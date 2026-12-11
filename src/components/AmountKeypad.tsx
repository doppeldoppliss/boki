// スマホの金額・数値の欄で、端末のキーボードのかわりに出すキー（docs/plan.md 6章59）。
// iPhone の数字のキーボードには ＋−×÷ がなく、式を打てなかった（PCは欄に式を打てる。6章44）。
// 欄を押すとこのキーが出て、式を打つと答えを上に出し、「次へ」で答えを入れて次の欄へ進む（PCの Enter と同じ）。
//
// 2026-12-11 の作り直し（iPhone で「2つ目の欄に打てない・タップ位置がずれる」と報告があった）：
// - どの欄に打つかは、React のフォーカスの知らせではなく、押したときの document.activeElement で決める
//   （ロックから戻った直後などに知らせが届かず、前の欄に打っていた）
// - 欄から欄へ移るとき（前の欄の blur → 次の欄の focus）にキーを一瞬閉じない（閉じると下の余白が外れて画面が跳び、
//   欄がキーの裏に隠れていた）。下の余白は、キーを一度出したら画面を移るまで外さない
// - 余白を付けてから欄の位置を測って動かす（同じ処理の中で、この順に）
import { useEffect, useLayoutEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router'
import { type KeypadKey, typeKeypadKey } from '../domain/amount'
import { setBottomSpace } from './bottomSpace'

/** キーで打てる欄（AmountInput が、描くたびに新しい中身で登録する） */
export interface KeypadClient {
  /** 欄の名前（「借方1行目の金額」など） */
  label: string
  /** 欄にいま出ている文字（式・3桁区切りの数） */
  text: string
  /** 式の答え・知らせ（「＝ 120（「次へ」で入れる）」など）。null は出さない */
  status: { text: string; alert?: boolean } | null
  /** 「次へ」のキーの文字 */
  enterLabel: string
  /** 欄の文字を入れかえる（打ったのと同じように読む） */
  type: (text: string) => void
  /** 「次へ」。受けなかったら false（欄を離れてキーを閉じる） */
  enter: () => boolean
}

/** アプリのキーを使うか（止めるときは false にする。スマホは端末の数字のキーボードに戻る） */
export const APP_KEYPAD_ENABLED = true

/**
 * 指で操作する端末か（スマホ・タブレット）。アプリのキーは、幅が狭く、かつ指で操作する端末だけで使う。
 * PCで窓を細くしたときは、これまでどおりキーボードで打つ（幅だけで決めていたら、キーボードで打てなくなっていた。2026-12-11。docs/plan.md 6章60）
 */
export function useTouchScreen(): boolean {
  const query = '(pointer: coarse)'
  const [touch, setTouch] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mql = window.matchMedia(query)
    const onChange = () => setTouch(mql.matches)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [])
  return touch
}

/** キーで打てる欄（スマホで、電卓を開いていないとき） */
const clients = new Map<HTMLInputElement, KeypadClient>()
/** いまキーで打っている欄（フォーカスのある、登録された欄） */
let active: HTMLInputElement | null = null
const listeners = new Set<() => void>()
/** 変わるたびに増やす（打った文字が変わったときも、キーを描き直すため） */
let version = 0
const notify = () => {
  version++
  listeners.forEach((f) => f())
}

function registered(el: Element | null): HTMLInputElement | null {
  return el instanceof HTMLInputElement && clients.has(el) ? el : null
}

/**
 * いまフォーカスのある欄から、打つ欄を決め直す。ページにフォーカスがないとき（ロックから戻った直後など）は focusin が来ないので、
 * 欄を押したとき（AmountInput）・「次へ」のあとにも呼ぶ
 */
export function refreshKeypad(): void {
  refresh()
}

function refresh(): void {
  const next = registered(document.activeElement)
  if (next !== active) {
    active = next
    notify()
  }
}

/** 欄を登録する（描くたびに呼んで中身を新しくする） */
export function registerKeypadInput(input: HTMLInputElement, client: KeypadClient): void {
  clients.set(input, client)
  if (active === input) notify()
  else if (document.activeElement === input) refresh()
}

/** 欄の登録を外す（欄が消えた・電卓を開いた・採点した） */
export function unregisterKeypadInput(input: HTMLInputElement): void {
  if (!clients.delete(input)) return
  if (active === input) {
    active = null
    notify()
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('focusin', refresh)
  // 欄から欄へ移るときは、前の欄の blur のあとに次の欄の focus が来るので、少し待ってから決める（キーを一瞬閉じない）
  document.addEventListener('focusout', () => window.setTimeout(refresh, 0))
  // ロックから戻ったときなど、フォーカスの知らせが届かないことがあるので、見直す
  document.addEventListener('visibilitychange', () => window.setTimeout(refresh, 0))
  window.addEventListener('pageshow', () => window.setTimeout(refresh, 0))
  window.addEventListener('focus', () => window.setTimeout(refresh, 0))
  // それでも知らせが来ない場面（アプリが欄にフォーカスを移したときなど）のため、キーで打てる欄がある画面では少しごとに見直す
  window.setInterval(() => {
    if (clients.size > 0) refresh()
  }, 300)
}

function useActiveClient(): { input: HTMLInputElement; client: KeypadClient } | null {
  // 中身（打った文字など）が変わったときも描き直す（登録のたびに notify が来る）
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => version,
    () => 0,
  )
  const input = active
  const client = input ? clients.get(input) : undefined
  return input && client ? { input, client } : null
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
/** キーを出しているあいだ、ページの下に足す余白（rem）。キーに隠れた欄までスクロールできるように */
const SPACE_REM = 22
/** 欄をこれより上（見出しの裏）に置かない（px） */
const TOP_LIMIT = 120

/** 押したときにキーで打つ欄（その時点のフォーカスで決める）。なければ null */
function target(): { input: HTMLInputElement; client: KeypadClient } | null {
  const input = registered(document.activeElement)
  const client = input ? clients.get(input) : undefined
  return input && client ? { input, client } : null
}

/**
 * スマホの金額のキー。画面に1つだけ置く（Layout）。キーで打てる欄にフォーカスがあるあいだだけ、画面の下（「解答する」の帯の上）に出す。
 * キーを押しても欄からフォーカスを外さない（押し下げの既定の動きを止める）
 */
export function AmountKeypad() {
  const current = useActiveClient()
  const panelRef = useRef<HTMLDivElement>(null)
  const longPress = useRef<{ timer: number; fired: boolean } | null>(null)
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  const { pathname } = useLocation()
  const open = current !== null
  const input = current?.input ?? null
  // 下の「解答する」などの帯の上に出す（帯が隠れないように。電卓と同じ）
  const barHeight = open ? (document.querySelector<HTMLElement>('[data-action-bar]')?.offsetHeight ?? 0) : 0

  useEffect(() => {
    if (!open) return
    window.addEventListener('resize', rerender)
    return () => window.removeEventListener('resize', rerender)
  }, [open])

  // 余白を付けてから、打つ欄がキーの裏・見出しの裏に隠れていれば、見えるところまでだけスクロールする。
  // キーを出しているあいだは、ページに印を付ける（大問まるごとの「資料を見る」ボタンなど、キーと重なる物を隠すため）
  useLayoutEffect(() => {
    if (!input || !panelRef.current) {
      delete document.documentElement.dataset.keypadOpen
      return
    }
    document.documentElement.dataset.keypadOpen = ''
    setBottomSpace('keypad', SPACE_REM)
    const panel = panelRef.current.getBoundingClientRect()
    const rect = input.getBoundingClientRect()
    const below = rect.bottom - (panel.top - 8)
    if (below > 0) window.scrollBy({ top: below })
    else if (rect.top < TOP_LIMIT) window.scrollBy({ top: rect.top - TOP_LIMIT })
  }, [input, barHeight])

  // 余白は、キーを閉じても画面を移るまで外さない（閉じたときに画面が跳んで、押す所がずれないように）
  useEffect(() => () => setBottomSpace('keypad', null), [pathname])

  if (!current) return null

  const press = (key: KeypadKey | 'ENTER') => {
    const t = target()
    if (!t) {
      // 打つ欄にフォーカスがない（ロックから戻った直後など）：前の欄に打たず、キーを閉じる
      refresh()
      return
    }
    if (key === 'ENTER') {
      if (!t.client.enter()) t.input.blur()
      // 次の欄へ移ったことを、フォーカスの知らせが来なくても拾う（式の答えを入れてから進むときは、少し遅れて移る）
      window.setTimeout(refresh, 0)
      window.setTimeout(refresh, 50)
      return
    }
    t.client.type(typeKeypadKey(t.client.text, key))
  }
  const stopLongPress = () => {
    if (longPress.current) window.clearTimeout(longPress.current.timer)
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
            {current.client.label}
            {current.client.text !== '' && (
              <>
                ：<b className="text-sm text-slate-800 tabular-nums">{current.client.text}</b>
              </>
            )}
          </span>
          {current.client.status ? (
            <b className={`block truncate text-sm tabular-nums ${current.client.status.alert ? 'text-rose-700' : 'text-slate-800'}`}>
              {current.client.status.text}
            </b>
          ) : (
            <span className="block truncate text-xs text-slate-400">＋−×÷ で式も打てます（⌫ 長押しで全部消す）</span>
          )}
        </p>
        <button type="button" onClick={() => target()?.input.blur()} className="h-8 shrink-0 rounded-lg bg-slate-100 px-3 text-sm">
          閉じる
        </button>
      </div>
      <div className="grid grid-cols-5 gap-1.5">
        {KEYS.map(({ key, label, tone }) => (
          <button
            key={key}
            type="button"
            aria-label={key === 'BS' ? '1文字消す（長押しで全部消す）' : key === 'ENTER' ? current.client.enterLabel : undefined}
            onPointerDown={() => {
              if (key !== 'BS') return
              stopLongPress()
              const state = {
                fired: false,
                timer: window.setTimeout(() => {
                  state.fired = true
                  target()?.client.type('')
                }, LONG_PRESS_MS),
              }
              longPress.current = state
            }}
            onPointerUp={stopLongPress}
            onPointerLeave={stopLongPress}
            onPointerCancel={stopLongPress}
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
            {key === 'ENTER' ? current.client.enterLabel : label}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  )
}
