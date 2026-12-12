// スマホの金額・数値の欄で、端末のキーボードのかわりに出すキー（docs/plan.md 6章59）。
// iPhone の数字のキーボードには ＋−×÷ がなく、式を打てなかった（PCは欄に式を打てる。6章44）。
// 欄を押すとこのキーが出て、式を打つと答えを上に出し、「入力」で答えを入れて次の欄へ進む。
// 「入力」は答えを欄に入れるだけで、解答（採点）はしない（2026-12-12 本人の指摘。docs/plan.md 6章65）。前は「次へ」（最後の欄では「解答」）と出し、
// PCの Enter と同じく、埋める欄が残っていなければ解答していた。解答は、キーのすぐ下の「解答する」だけにする
//
// 2026-12-11 の作り直し（iPhone で「2つ目の欄に打てない・タップ位置がずれる」と報告があった）：
// - どの欄に打つかは、React のフォーカスの知らせではなく、押したときの document.activeElement で決める
//   （ロックから戻った直後などに知らせが届かず、前の欄に打っていた）
// - 欄から欄へ移るとき（前の欄の blur → 次の欄の focus）にキーを一瞬閉じない（閉じると下の余白が外れて画面が跳び、
//   欄がキーの裏に隠れていた）。下の余白は、キーを一度出したら画面を移るまで外さない
// - 余白を付けてから欄の位置を測って動かす（同じ処理の中で、この順に）
//
// カーソル（2026-12-12。docs/plan.md 6章62）：数字や記号のキーを長押しして、そのまま左右になぞると、打つ位置が動く
// （iPhone のスペースキーの長押しと同じ感じ）。長い式の途中を、全部消さずに直せる。カーソルはキーの上の行に出す
// （欄は端末に「打てない欄」と思わせているので、欄の中にはカーソルが出ない）
import { useEffect, useLayoutEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router'
import { type KeypadKey, caretIndex, moveCaret, typeKeypadKeyAt } from '../domain/amount'
import { setBottomSpace } from './bottomSpace'

/** キーで打てる欄（AmountInput が、描くたびに新しい中身で登録する） */
export interface KeypadClient {
  /** 欄の名前（「借方1行目の金額」など） */
  label: string
  /** 欄にいま出ている文字（式・3桁区切りの数） */
  text: string
  /** 式の答え・知らせ（「＝ 120（「入力」で入れる）」など）。null は出さない */
  status: { text: string; alert?: boolean } | null
  /** 欄の文字を入れかえる（打ったのと同じように読む）。tail：カーソルより右にある文字の数（数字の途中を直しているとき、先頭の0を残すのに使う。6章70） */
  type: (text: string, tail?: number) => void
  /** 「入力」：答えを欄に入れて、次のまだ埋めていない欄へ進む（解答はしない）。受けなかったら false（欄を離れてキーを閉じる） */
  enter: () => boolean
  /** 「＋行」（仕訳で、同じ側に行を足す。足せる欄だけ）。足せたら true（式が途中で答えが出ないときは false） */
  addLine?: () => boolean
}

/** PCの Enter にあたるキーの名前（式の答えの知らせにも使う） */
export const KEYPAD_ENTER_LABEL = '入力'

/** アプリのキーを使うか（止めるときは false にする。スマホは端末の数字のキーボードに戻る） */
export const APP_KEYPAD_ENABLED = true

/** キーで打てる欄（スマホで、電卓を開いていないとき） */
const clients = new Map<HTMLInputElement, KeypadClient>()
/** いまキーで打っている欄（フォーカスのある、登録された欄） */
let active: HTMLInputElement | null = null
/** カーソルの位置：カーソルより右にある文字の数（カンマは数えない。0＝いちばん右。domain/amount.ts の moveCaret）。欄を移ったら右端に戻す */
let caretTail = 0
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
 * 欄を押したとき（AmountInput）・「入力」のあとにも呼ぶ
 */
export function refreshKeypad(): void {
  refresh()
}

function refresh(): void {
  const next = registered(document.activeElement)
  if (next !== active) {
    active = next
    caretTail = 0
    notify()
  }
}

/**
 * 欄を登録する（描くたびに呼んで中身を新しくする）。
 * 下の余白は、キーで打てる欄が画面に出たときから付けておく（2026-12-12。docs/plan.md 6章69③）。前はキーをはじめて出したときに付けていたので、
 * 仕訳の1つ目の金額を打つところで、科目を選ぶ欄が閉じてページが短くなり、画面が上へ戻っていた（そのあと貸方の科目でまた下がる）
 */
export function registerKeypadInput(input: HTMLInputElement, client: KeypadClient): void {
  clients.set(input, client)
  setBottomSpace('keypad', SPACE_REM)
  if (active === input) notify()
  else if (document.activeElement === input) refresh()
}

/**
 * キーのための下の余白を外す。採点したとき、一問一答の画面が呼ぶ（2026-12-12。docs/plan.md 6章69①）。
 * 前は画面を移るまで残していたので、解説の下に約350pxの空白が残っていた。キーを閉じただけでは外さない（画面が跳んで、押す所がずれるため。6章59③）
 */
export function releaseKeypadSpace(): void {
  setBottomSpace('keypad', null)
}

/** 欄の登録を外す（欄が消えた・電卓を開いた・採点した） */
export function unregisterKeypadInput(input: HTMLInputElement): void {
  if (!clients.delete(input)) return
  if (active === input) {
    active = null
    caretTail = 0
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
  { key: 'ENTER', label: KEYPAD_ENTER_LABEL, tone: 'enter' },
]

/** ⌫ をこの時間押し続けたら、欄をすべて消す */
const LONG_PRESS_MS = 500
/** ⌫ 以外のキーをこの時間押し続けたら、左右になぞってカーソルを動かせるようにする */
const CURSOR_HOLD_MS = 400
/** 長押しになる前に指がこれより動いたら、長押しとはみなさない（px） */
const CURSOR_SLOP_PX = 10
/** カーソルを1文字動かすのに、指を動かす幅（px）。画面の幅をなぞると25文字ほど動く */
const CURSOR_STEP_PX = 12
/** キーを出しているあいだ、ページの下に足す余白（rem）。キーに隠れた欄までスクロールできるように */
const SPACE_REM = 22
/** 欄をこれより上（見出しの裏）に置かない（px） */
const TOP_LIMIT = 120
/** 問題文の帯（3行）が出ているときは、その下まで。帯を開いて全文を出しているときは、ここまでで止める（px） */
const TOP_LIMIT_MAX = 200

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
  // カーソルを動かす長押し。armed：長押しになった（なぞれば動く）。moved：実際に動かした（指を離しても、押したキーは打たない）
  const slide = useRef<{ id: number; startX: number; x: number; timer: number; armed: boolean; moved: boolean } | null>(null)
  const suppressClick = useRef(false)
  const [cursorMode, setCursorMode] = useState(false)
  const textRef = useRef<HTMLElement>(null)
  const caretRef = useRef<HTMLSpanElement>(null)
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
    // 一問一答の問題文の帯（PlayScreen。出ていないときは高さ0）の裏にも置かない
    const peekBottom = document.querySelector<HTMLElement>('[data-question-peek]')?.getBoundingClientRect().bottom ?? 0
    const topLimit = Math.min(Math.max(TOP_LIMIT, peekBottom + 8), TOP_LIMIT_MAX)
    if (below > 0) window.scrollBy({ top: below })
    else if (rect.top < topLimit) window.scrollBy({ top: rect.top - topLimit })
  }, [input, barHeight])

  // 余白は、キーを閉じても画面を移るまで外さない（閉じたときに画面が跳んで、押す所がずれないように）。一問一答は、採点したときにも外す（releaseKeypadSpace）
  useEffect(() => () => setBottomSpace('keypad', null), [pathname])

  const text = current?.client.text ?? ''
  const tail = moveCaret(text, caretTail, 0)
  const caretAt = caretIndex(text, tail)
  // 長い式でも、カーソルのある所がキーの上の行に見えるように、行の中を横に送る
  useLayoutEffect(() => {
    const box = textRef.current
    const caret = caretRef.current
    if (!box || !caret) return
    const x = caret.offsetLeft
    if (x < box.scrollLeft + 4) box.scrollLeft = Math.max(x - 16, 0)
    else if (x > box.scrollLeft + box.clientWidth - 4) box.scrollLeft = x - box.clientWidth + 16
  }, [text, caretAt, open])

  const endSlide = () => {
    if (slide.current) window.clearTimeout(slide.current.timer)
    slide.current = null
    setCursorMode(false)
  }
  // キーが閉じたら、長押しの途中でもやめる
  useEffect(() => {
    if (!open) endSlide()
  }, [open])

  if (!current) return null

  const press = (key: KeypadKey | 'ENTER') => {
    const t = target()
    if (!t) {
      // 打つ欄にフォーカスがない（ロックから戻った直後など）：前の欄に打たず、キーを閉じる
      refresh()
      return
    }
    if (key === 'ENTER') {
      // 答えを入れたあとの欄・次の欄では、右端から打つ
      caretTail = 0
      if (!t.client.enter()) t.input.blur()
      // 次の欄へ移ったことを、フォーカスの知らせが来なくても拾う（式の答えを入れてから進むときは、少し遅れて移る）
      window.setTimeout(refresh, 0)
      window.setTimeout(refresh, 50)
      return
    }
    // 覚えていた位置が文字数を超えていたら、いまの文字数に合わせ直す（合わせずに打つと、打った数字の左にカーソルが残る。docs/plan.md 6章70）
    caretTail = moveCaret(t.client.text, caretTail, 0)
    t.client.type(typeKeypadKeyAt(t.client.text, caretTail, key), caretTail)
  }
  /**
   * 「＋行」：打っている欄と同じ側に行を足す（2026-12-12。docs/plan.md 6章63）。これまではキーを閉じてから、欄の下の「＋ 行を追加」を押していた。
   * 足したら、キーを閉じる（足した行の科目を選ぶ欄が開くので、その上に重ならないように）。科目を選ぶと、足した行の金額の欄でキーがまた出る。
   * 閉じるのは、足した結果が画面に入ってから（同じ処理の中で欄を離れると、打ちかけの式の答えを入れ直して、足した行を消してしまう）
   */
  const addLine = () => {
    const t = target()
    if (!t) {
      refresh()
      return
    }
    if (!t.client.addLine?.()) return
    caretTail = 0
    window.setTimeout(() => t.input.blur(), 0)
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
          {/* 打っている数・式もここに出す（問題文の帯を開いたときなど、欄が隠れても見えるように）。カーソル（打つ位置）もここに出す */}
          <span className="flex items-baseline text-xs text-slate-500">
            <span className="max-w-[45%] shrink-0 truncate">
              {current.client.label}
              {text !== '' && '：'}
            </span>
            {text !== '' && (
              <b ref={textRef} className="relative min-w-0 flex-1 overflow-hidden whitespace-nowrap text-sm text-slate-800 tabular-nums">
                {text.slice(0, caretAt)}
                <span
                  ref={caretRef}
                  data-caret=""
                  aria-hidden="true"
                  className={`-mx-px inline-block h-4 w-0.5 translate-y-0.5 rounded-full ${cursorMode ? 'bg-brand-700' : 'animate-pulse bg-brand-600'}`}
                />
                {text.slice(caretAt)}
              </b>
            )}
          </span>
          {cursorMode ? (
            <b className="block truncate text-sm text-brand-800">◀ ▶ 左右になぞると、カーソルが動きます</b>
          ) : current.client.status ? (
            <b className={`block truncate text-sm tabular-nums ${current.client.status.alert ? 'text-rose-700' : 'text-slate-800'}`}>
              {current.client.status.text}
            </b>
          ) : text === '' ? (
            <span className="block truncate text-xs text-slate-400">＋−×÷ で式も打てます（⌫ 長押しで全部消す）</span>
          ) : (
            <span className="block truncate text-xs text-slate-400">キーを長押し→左右になぞると、カーソルが動きます</span>
          )}
        </p>
        {current.client.addLine && (
          <button type="button" onClick={addLine} aria-label="行を追加" className="h-8 shrink-0 rounded-lg border border-brand-700 px-2.5 text-sm font-bold text-brand-700">
            ＋行
          </button>
        )}
        <button type="button" onClick={() => target()?.input.blur()} className="h-8 shrink-0 rounded-lg bg-slate-100 px-3 text-sm">
          閉じる
        </button>
      </div>
      <div
        // 数字や記号のキーを長押しして、そのまま左右になぞると、カーソルが動く。なぞっているあいだ、ページが動かないように touch-none
        className={`grid touch-none grid-cols-5 gap-1.5 [-webkit-touch-callout:none] ${cursorMode ? '[&>button]:opacity-40' : ''}`}
        onPointerDown={(e) => {
          suppressClick.current = false
          endSlide()
          const key = (e.target as HTMLElement).closest<HTMLElement>('button[data-key]')?.dataset.key
          // ⌫ の長押しは「全部消す」。打つ欄がないときも始めない
          if (!key || key === 'BS' || !target()) return
          const state = {
            id: e.pointerId,
            startX: e.clientX,
            x: e.clientX,
            armed: false,
            moved: false,
            timer: window.setTimeout(() => {
              state.armed = true
              setCursorMode(true)
            }, CURSOR_HOLD_MS),
          }
          slide.current = state
        }}
        onPointerMove={(e) => {
          const state = slide.current
          if (!state || state.id !== e.pointerId) return
          if (!state.armed) {
            // 長押しになる前に指が流れたら、カーソルは動かさない（速く打っていて指がすべったときに、打つ位置が変わらないように）
            if (Math.abs(e.clientX - state.startX) > CURSOR_SLOP_PX) endSlide()
            else state.x = e.clientX
            return
          }
          const steps = Math.trunc((e.clientX - state.x) / CURSOR_STEP_PX)
          if (steps === 0) return
          state.x += steps * CURSOR_STEP_PX
          if (!state.moved) {
            state.moved = true
            // 動かしたら、指を離しても押したキーは打たない。指がキーの外へ出ても、なぞりを受けつづける
            suppressClick.current = true
            try {
              e.currentTarget.setPointerCapture(e.pointerId)
            } catch {
              // 受けつづけられない端末でも、キーの上をなぞるあいだは動く
            }
          }
          const t = target()
          if (!t) return
          // 右へなぞると右へ（右にある文字が減る）
          const next = moveCaret(t.client.text, caretTail, -steps)
          if (next !== caretTail) {
            caretTail = next
            notify()
          }
        }}
        onPointerUp={endSlide}
        onPointerCancel={endSlide}
      >
        {KEYS.map(({ key, label, tone }) => (
          <button
            key={key}
            type="button"
            data-key={key}
            aria-label={key === 'BS' ? '1文字消す（長押しで全部消す）' : undefined}
            onPointerDown={() => {
              if (key !== 'BS') return
              stopLongPress()
              const state = {
                fired: false,
                timer: window.setTimeout(() => {
                  state.fired = true
                  caretTail = 0
                  target()?.client.type('')
                }, LONG_PRESS_MS),
              }
              longPress.current = state
            }}
            onPointerUp={stopLongPress}
            onPointerLeave={stopLongPress}
            onPointerCancel={stopLongPress}
            onClick={() => {
              // カーソルを動かしたあとに指を離したときは、押したキーを打たない
              if (suppressClick.current) {
                suppressClick.current = false
                return
              }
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
            {label}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  )
}
