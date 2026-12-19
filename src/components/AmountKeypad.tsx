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
//
// 入り直し（2026-12-19 本人の提案。docs/plan.md 6章84）：値の入った欄を一度離れて、もう一度入ったら、最初に打った数字で前の値を置きかえる
// （前は右端に足されて、「8,000」が「80,005」になった）。⌫・カーソル移動・演算のキーは、前の値を消さずに、今までどおり働く
//
// 欄の数字を押してカーソルを置く（2026-12-19 本人の要望。docs/plan.md 6章85）：もう打っている欄の数字を押す・左右になぞると、そこにカーソルが入る
// （欄の側は AmountInput。カーソルの線は欄の中にも出す）。長押し→なぞる動きも残す
//
// 押したのに打てないことがある（2026-12-13 本人の報告。docs/plan.md 6章73）：キーを、ボタンの「クリック」の知らせではなく、
// 指が着いた・離れたという知らせ（ポインター）で受ける。iPhone は、前の指を離す前に次の指が着いたとき・押しているあいだに指がすべったとき・
// キーのすき間を押したときに、クリックを知らせない。どのキーか・打つかどうかの決め方は keypadTaps.ts
import { useEffect, useLayoutEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { useLocation } from 'react-router'
import { type KeypadKey, caretIndex, moveCaret, typeKeypadKeyAt, typeKeypadKeyOnReentry } from '../domain/amount'
import { setBottomSpace } from './bottomSpace'
import { logKeypadMiss } from '../storage/keypadLog'
import { type Box, type KeypadMissReason, isSlipAfterKey, isStrayTouch, nearestKey, releasedOnKey } from './keypadTaps'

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

/** キーで打てる欄（スマホ） */
const clients = new Map<HTMLInputElement, KeypadClient>()
/** いまキーで打っている欄（フォーカスのある、登録された欄） */
let active: HTMLInputElement | null = null
/** カーソルの位置：カーソルより右にある文字の数（カンマは数えない。0＝いちばん右。domain/amount.ts の moveCaret）。欄を移ったら右端に戻す */
let caretTail = 0
/**
 * 入り直して、まだ何も打っていない（docs/plan.md 6章84）。値の入った欄に入ったときに立て、キーを打つ・カーソルを動かす・全部消す・「入力」で下ろす。
 * キーのまわりに触って一瞬外れただけ（6章74）・ほかのアプリから戻っただけのときは、打つ欄（active）が変わらないので、立たない
 */
let reentry = false
/** 押しそこないで外れて、すぐ戻すところの欄（戻すまでのあいだに打つ欄を決め直すと、入り直しと取りちがえるので、決め直さない） */
let comingBack: HTMLInputElement | null = null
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
  if (next === null && comingBack !== null) return
  if (next !== active) {
    active = next
    caretTail = 0
    reentry = next !== null && (clients.get(next)?.text ?? '') !== ''
    notify()
  }
}

/** 入り直しの印を下ろす（下ろしたら、キーと欄を描き直す） */
function endReentry(): void {
  if (!reentry) return
  reentry = false
  notify()
}

/**
 * 欄の側から見た、スマホのキーの様子。reentry：入り直して、まだ何も打っていない（欄に色を付ける。6章84）。
 * tail：この欄に打っているときの、カーソルの位置（カーソルより右にある文字の数。欄の中に線を引く。6章85）。打っていない・入り直したところなら null
 */
export function useKeypadField(ref: { readonly current: HTMLInputElement | null }): { reentry: boolean; tail: number | null } {
  // 数1つにまとめて持つ（−1：この欄に打っていない、−2：入り直したところ、0以上：カーソルの位置）
  const code = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => (active === null || active !== ref.current ? -1 : reentry ? -2 : caretTail),
    () => -1,
  )
  return { reentry: code === -2, tail: code >= 0 ? code : null }
}

/** いま、この欄にキーで打っているか */
export function isKeypadActive(input: HTMLInputElement): boolean {
  return active === input
}

/**
 * 欄の数字を押した・なぞった所へ、カーソルを動かす（docs/plan.md 6章85）。この欄に打っていないときは何もしない。
 * 入り直したところ（6章84）で動かしたら、置きかえはやめて、今までどおり途中を直す
 */
export function setKeypadCaret(input: HTMLInputElement, tail: number): void {
  const client = clients.get(input)
  if (active !== input || !client) return
  const next = moveCaret(client.text, tail, 0)
  if (next === caretTail && !reentry) return
  caretTail = next
  reentry = false
  notify()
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

/** 欄の登録を外す（欄が消えた・採点した） */
export function unregisterKeypadInput(input: HTMLInputElement): void {
  if (!clients.delete(input)) return
  if (active === input) {
    active = null
    caretTail = 0
    reentry = false
    notify()
  }
}

/** 最後に画面に触った所（欄からフォーカスが外れたのが、押しそこないかを決めるのに使う。docs/plan.md 6章74） */
let lastTouch: { y: number; at: number; target: Element | null; key: string | null } | null = null
/** この時間より前に触った所は、フォーカスが外れたこととは関係がないとみる（ms） */
const STRAY_TOUCH_MS = 700
/** キーのほかの、押せる物 */
const CONTROL = 'button:not(:disabled), a[href], input, select, textarea, summary, label, [role="button"]'

/**
 * キーで打っている欄からフォーカスが外れたとき、キーを閉じずに欄へ戻すか（2026-12-13 本人の報告。docs/plan.md 6章74）。
 * キーを打つつもりで、キーのまわり（板の文字、下の帯の余白、押せない状態の「解答する」など）に触ると、欄からフォーカスが外れてキーが閉じていた。
 * 欄（AmountInput）も、離れたときの片づけ（打ちかけの式を捨てるなど）の前にこれを見る
 */
export function keypadKeepsFocus(input: HTMLInputElement, related: EventTarget | null): boolean {
  // ほかの欄・ボタンへフォーカスが移った：そのまま
  if (related !== null || input !== active || lastTouch === null) return false
  if (performance.now() - lastTouch.at > STRAY_TOUCH_MS) return false
  const panel = document.querySelector('[data-keypad-panel]')
  if (!panel) return false
  return isStrayTouch({
    y: lastTouch.y,
    panelTop: panel.getBoundingClientRect().top,
    key: lastTouch.key,
    onControl: lastTouch.key === null && lastTouch.target?.closest(CONTROL) != null,
  })
}

/** 押したのに打たなかった押しを、端末に残す（不具合の調べ用。記録の画面で見る。docs/plan.md 6章79） */
function miss(reason: KeypadMissReason, key: string, holdMs = 0, dx = 0, dy = 0): void {
  logKeypadMiss({ at: Date.now(), reason, key, holdMs: Math.round(holdMs), dx: Math.round(dx), dy: Math.round(dy) })
}

/** キーの外（板の文字、下の帯の余白など）を押したら、残す。キーの並びの中と、押せるボタンは数えない */
function noteOutsideTouch(target: Element | null, x: number, y: number): void {
  if (active === null || target === null) return
  const panel = document.querySelector('[data-keypad-panel]')
  const grid = panel?.querySelector('[data-keypad-grid]')
  if (!panel || !grid || grid.contains(target) || target.closest(CONTROL)) return
  if (y < panel.getBoundingClientRect().top) return
  const box = grid.getBoundingClientRect()
  miss('outside', '', 0, x - box.left, y - box.top)
}

/** キーの側から、わざと欄を離れる（「閉じる」「＋行」、最後の欄の「入力」）。押しそこないとして欄へ戻さないように、触った所の覚えを消してから離れる */
function leave(input: HTMLInputElement): void {
  lastTouch = null
  input.blur()
}

if (typeof document !== 'undefined') {
  document.addEventListener('focusin', refresh)
  // 触った所を覚える（ボタンなどの処理より先に）。押せない状態のボタンは、指の知らせ（pointerdown）が来ない端末があるので、touchstart も見る
  document.addEventListener(
    'pointerdown',
    (e) => {
      lastTouch = { y: e.clientY, at: performance.now(), target: e.target instanceof Element ? e.target : null, key: null }
      noteOutsideTouch(lastTouch.target, e.clientX, e.clientY)
    },
    true,
  )
  document.addEventListener(
    'touchstart',
    (e) => {
      const t = e.changedTouches[0]
      // 同じ押しの pointerdown をもう覚えていれば、そのまま（どのキーかも覚えているので、上書きしない）
      if (!t || (lastTouch !== null && performance.now() - lastTouch.at < 80)) return
      lastTouch = { y: t.clientY, at: performance.now(), target: e.target instanceof Element ? e.target : null, key: null }
    },
    { capture: true, passive: true },
  )
  // 欄から欄へ移るときは、前の欄の blur のあとに次の欄の focus が来るので、少し待ってから決める（キーを一瞬閉じない）
  document.addEventListener('focusout', (e) => {
    const input = registered(e.target instanceof Element ? e.target : null)
    // 押しそこないで外れたら、キーを閉じずに欄へ戻す
    const back = input !== null && keypadKeepsFocus(input, e.relatedTarget) ? input : null
    if (back) comingBack = back
    window.setTimeout(() => {
      if (back && comingBack === back) comingBack = null
      if (back && clients.has(back) && back.isConnected && registered(document.activeElement) === null) back.focus({ preventScroll: true })
      refresh()
    }, 0)
  })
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

type PadKey = KeypadKey | 'ENTER'

/** 押しているあいだの、1本の指 */
interface KeyTouch {
  key: PadKey
  /** 押したキーの位置（指を離した所がここから遠ければ、打たない） */
  box: Box
  /** 押した時刻と所（打たなかったときの記録に使う） */
  startAt: number
  startY: number
  startX: number
  x: number
  /** 長押しを待つタイマー（⌫：全部消す。ほか：カーソルを動かせるようにする） */
  timer: number
  /** 長押しになった（⌫ 以外。なぞればカーソルが動く） */
  armed: boolean
  /** カーソルを動かした・⌫ の長押しで全部消した（指を離しても、押したキーは打たない） */
  spent: boolean
}

/** キーの並び（5列×4段） */
const KEYS: { key: PadKey; label: string; tone?: 'op' | 'sub' | 'enter' }[] = [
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
/** 指の知らせで受けたあと、この時間のうちに届いたクリックは、同じ押しなので打たない（ms） */
const CLICK_AFTER_POINTER_MS = 700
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
  // いまキーに着いている指（ポインターの番号ごと。両手で打つと、2本が重なる）
  const touches = useRef(new Map<number, KeyTouch>())
  // 指の知らせを最後に受けた時刻（直後に届くクリックを、もう一度打たないため）
  const pointerAt = useRef(-Infinity)
  /** 最後にキー（「入力」のほか）を打った時刻。直後の「閉じる」「＋行」は、押しそこないとして受けない（docs/plan.md 6章75） */
  const typedAt = useRef(-Infinity)
  const [cursorMode, setCursorMode] = useState(false)
  const textRef = useRef<HTMLElement>(null)
  const caretRef = useRef<HTMLSpanElement>(null)
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  const { pathname } = useLocation()
  const open = current !== null
  const input = current?.input ?? null
  // 下の「解答する」などの帯の上に出す（帯が隠れないように）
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

  /** 着いている指をすべて捨てる（何も打たない） */
  const dropTouches = () => {
    for (const t of touches.current.values()) window.clearTimeout(t.timer)
    touches.current.clear()
    setCursorMode(false)
  }
  // キーが閉じたら、押している途中でもやめる
  useEffect(() => {
    if (!open) dropTouches()
  }, [open])

  if (!current) return null

  const press = (key: KeypadKey | 'ENTER') => {
    const t = target()
    if (!t) {
      // 打つ欄にフォーカスがない（ロックから戻った直後など）：前の欄に打たず、キーを閉じる
      miss('no-focus', key)
      refresh()
      return
    }
    if (key === 'ENTER') {
      // 答えを入れたあとの欄・次の欄では、右端から打つ
      caretTail = 0
      endReentry()
      if (!t.client.enter()) leave(t.input)
      // 次の欄へ移ったことを、フォーカスの知らせが来なくても拾う（式の答えを入れてから進むときは、少し遅れて移る）
      window.setTimeout(refresh, 0)
      window.setTimeout(refresh, 50)
      return
    }
    typedAt.current = performance.now()
    // 覚えていた位置が文字数を超えていたら、いまの文字数に合わせ直す（合わせずに打つと、打った数字の左にカーソルが残る。docs/plan.md 6章70）
    caretTail = moveCaret(t.client.text, caretTail, 0)
    // 打った結果を、その場で画面に入れる（次のキーが、打つ前の文字をもとにして、いま打った字を消さないように）
    if (reentry) {
      // 入り直して最初の1打：数字は前の値と置きかえる（演算は前の値に続け、⌫ は右端の1文字を消す）
      reentry = false
      caretTail = 0
      flushSync(() => t.client.type(typeKeypadKeyOnReentry(t.client.text, key), 0))
      // 打った文字が前と同じで欄が描き直されなくても（空にならない ⌫ はない。受けなかった演算など）、色を外す
      notify()
      return
    }
    flushSync(() => t.client.type(typeKeypadKeyAt(t.client.text, caretTail, key), caretTail))
  }
  /** 1本の指を終える。type：押したキーを打つか（カーソルを動かした・全部消したあとは、打たない） */
  const finishTouch = (id: number, type: boolean) => {
    const t = touches.current.get(id)
    if (!t) return
    window.clearTimeout(t.timer)
    touches.current.delete(id)
    if (t.armed) setCursorMode(false)
    if (type && !t.spent) press(t.key)
  }
  /**
   * 「＋行」：打っている欄と同じ側に行を足す（2026-12-12。docs/plan.md 6章63）。これまではキーを閉じてから、欄の下の「＋ 行を追加」を押していた。
   * 足したら、キーを閉じる（足した行の科目を選ぶ欄が開くので、その上に重ならないように）。科目を選ぶと、足した行の金額の欄でキーがまた出る。
   * 閉じるのは、足した結果が画面に入ってから（同じ処理の中で欄を離れると、打ちかけの式の答えを入れ直して、足した行を消してしまう）
   */
  const addLine = () => {
    // 続けて打っている途中で、÷ や ⌫ の上にずれて当たっただけなら、足さない
    if (isSlipAfterKey(performance.now(), typedAt.current)) {
      miss('guard', '＋行', performance.now() - typedAt.current)
      return
    }
    const t = target()
    if (!t) {
      refresh()
      return
    }
    if (!t.client.addLine?.()) return
    caretTail = 0
    endReentry()
    window.setTimeout(() => leave(t.input), 0)
  }
  return createPortal(
    <div
      ref={panelRef}
      role="group"
      data-keypad-panel=""
      aria-label="金額を打つキー"
      style={{ bottom: barHeight }}
      // キーを押しても欄のフォーカスを外さない（外れると、キーが閉じてしまう）
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      className={`fixed inset-x-0 z-30 mx-auto max-w-md touch-manipulation select-none rounded-t-2xl border border-slate-200 bg-white px-3 pt-2 pb-2.5 shadow-[0_-4px_16px_rgba(15,23,42,0.15)] ${
        barHeight > 0 ? '' : 'pb-[calc(0.625rem+env(safe-area-inset-bottom))]'
      }`}
    >
      {/* 文字の所とボタンのあいだは押しても何も起きないので、指を素通しにする（いちばん上の段のキーを、上に20pxずれて押しても打てるように。
          下の当たり判定の板が受ける。2026-12-14。docs/plan.md 6章79）。「C」「＋行」「閉じる」は今までどおり、ボタンが受ける（pointer-events-auto） */}
      <div className="pointer-events-none mb-1.5 flex min-h-9 items-center gap-2">
        <p className="min-w-0 flex-1 leading-tight" role="status" aria-live="polite">
          {/* 打っている数・式もここに出す（問題文の帯を開いたときなど、欄が隠れても見えるように）。カーソル（打つ位置）もここに出す */}
          <span className="flex items-baseline text-xs text-slate-500">
            <span className="max-w-[45%] shrink-0 truncate">
              {current.client.label}
              {text !== '' && '：'}
            </span>
            {text !== '' && reentry ? (
              // 入り直したところ：値の全体を選んだ見た目にする（数字を打つと置きかわる）
              <b ref={textRef} className="relative min-w-0 flex-1 overflow-hidden whitespace-nowrap text-sm text-slate-800 tabular-nums">
                <span data-reentry="" className="rounded bg-brand-100 px-1 py-0.5">
                  {text}
                </span>
              </b>
            ) : text !== '' ? (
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
            ) : null}
          </span>
          {cursorMode ? (
            <b className="block truncate text-sm text-brand-800">◀ ▶ 左右になぞると、カーソルが動きます</b>
          ) : current.client.status ? (
            <b className={`block truncate text-sm tabular-nums ${current.client.status.alert ? 'text-rose-700' : 'text-slate-800'}`}>
              {current.client.status.text}
            </b>
          ) : text === '' ? (
            <span className="block truncate text-xs text-slate-400">＋−×÷ で式も打てます</span>
          ) : reentry ? (
            <span className="block truncate text-xs text-slate-500">打つと置きかわります（⌫ は1字消す）</span>
          ) : (
            <span className="block truncate text-xs text-slate-400">欄の数字を押すと、そこにカーソルが入ります</span>
          )}
        </p>
        {current.client.addLine && (
          <button type="button" onClick={addLine} aria-label="行を追加" className="pointer-events-auto h-8 shrink-0 rounded-lg border border-brand-700 px-2.5 text-sm font-bold text-brand-700">
            ＋行
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            // 続けて打っている途中で、⌫ の上にずれて当たっただけなら、閉じない
            if (isSlipAfterKey(performance.now(), typedAt.current)) {
              miss('guard', '閉じる', performance.now() - typedAt.current)
              return
            }
            const t = target()
            if (t) leave(t.input)
          }}
          className="pointer-events-auto h-8 shrink-0 rounded-lg bg-slate-100 px-3 text-sm"
        >
          閉じる
        </button>
        {/* 「C」：欄を全部消す（2026-12-13 本人の希望。docs/plan.md 6章76）。⌫ の長押しでも消せるが、気づきにくい。
            並びは左から「＋行」「閉じる」「C」（2026-12-19 本人の希望で、C を「閉じる」の右へ。いつも右端で、⌫ の真上。6章85）。
            「閉じる」「＋行」と同じく、キーを打った直後（続けて打っている途中で、上にずれて当たったとき）は受けない */}
        <button
          type="button"
          onClick={() => {
            if (isSlipAfterKey(performance.now(), typedAt.current)) {
              miss('guard', 'C', performance.now() - typedAt.current)
              return
            }
            const t = target()
            if (!t) {
              refresh()
              return
            }
            caretTail = 0
            reentry = false
            flushSync(() => t.client.type('', 0))
          }}
          disabled={text === ''}
          aria-label="全部消す"
          className="pointer-events-auto h-8 w-10 shrink-0 rounded-lg bg-slate-100 text-sm font-bold text-slate-700 disabled:text-slate-300"
        >
          C
        </button>
      </div>
      <div
        // 数字や記号のキーを長押しして、そのまま左右になぞると、カーソルが動く。なぞっているあいだ、ページが動かないように touch-none
        data-keypad-grid=""
        className={`relative grid touch-none grid-cols-5 gap-1.5 [-webkit-touch-callout:none] ${cursorMode ? '[&>button]:opacity-40' : ''}`}
        onPointerDown={(e) => {
          pointerAt.current = performance.now()
          // 前の指がまだ離れていなければ、そのキーを先に打つ（両手で速く打つと、前の指を離す前に次の指が着く。順番どおりに入るように）。
          // 長押しになっていた指（カーソルを動かす途中など）は、打たずに終える
          for (const [id, t] of [...touches.current]) finishTouch(id, !t.armed)
          const buttons = [...e.currentTarget.querySelectorAll<HTMLElement>('button[data-key]')]
          const boxes = buttons.map((b) => ({ key: b.dataset.key as PadKey, box: b.getBoundingClientRect() }))
          // キーとキーのすき間・キーのまわりの余白を押したときは、いちばん近いキー
          const key = nearestKey(boxes, e.clientX, e.clientY)
          if (!key) return
          // どのキーとして受けたかを覚える（このあと欄からフォーカスが外れても、押しそこないなら閉じないため）
          if (lastTouch) lastTouch.key = key
          if (!target()) {
            // 打つ欄にフォーカスがない（ロックから戻った直後など）：キーを閉じる
            miss('no-focus', key)
            refresh()
            return
          }
          // マウスは、キーの外で離しても「離した」知らせが届くようにする（指は、はじめから届く）
          if (e.pointerType === 'mouse') {
            try {
              e.currentTarget.setPointerCapture(e.pointerId)
            } catch {
              // 受けつづけられなくても、キーの上で離せば打てる
            }
          }
          const state: KeyTouch = {
            key,
            box: boxes.find((b) => b.key === key)!.box,
            startAt: performance.now(),
            startY: e.clientY,
            startX: e.clientX,
            x: e.clientX,
            armed: false,
            spent: false,
            timer: window.setTimeout(
              () => {
                if (key === 'BS') {
                  // ⌫ の長押しは「全部消す」
                  state.spent = true
                  caretTail = 0
                  reentry = false
                  target()?.client.type('')
                } else {
                  state.armed = true
                  setCursorMode(true)
                }
              },
              key === 'BS' ? LONG_PRESS_MS : CURSOR_HOLD_MS,
            ),
          }
          touches.current.set(e.pointerId, state)
        }}
        onPointerMove={(e) => {
          const state = touches.current.get(e.pointerId)
          if (!state) return
          if (state.key === 'BS') {
            // 指が ⌫ から大きく外れたら、「全部消す」の長押しをやめる
            if (!releasedOnKey(state.box, e.clientX, e.clientY)) window.clearTimeout(state.timer)
            return
          }
          if (!state.armed) {
            // 長押しになる前に指が流れたら、カーソルは動かさない（速く打っていて指がすべったときに、打つ位置が変わらないように）。押したキーは、離したときに打つ
            if (Math.abs(e.clientX - state.startX) > CURSOR_SLOP_PX) window.clearTimeout(state.timer)
            else state.x = e.clientX
            return
          }
          const steps = Math.trunc((e.clientX - state.x) / CURSOR_STEP_PX)
          if (steps === 0) return
          state.x += steps * CURSOR_STEP_PX
          if (!state.spent) {
            // 動かしたら、指を離しても押したキーは打たない。指がキーの外へ出ても、なぞりを受けつづける
            state.spent = true
            try {
              e.currentTarget.setPointerCapture(e.pointerId)
            } catch {
              // 受けつづけられない端末でも、キーの上をなぞるあいだは動く
            }
          }
          const t = target()
          if (!t) return
          // 右へなぞると右へ（右にある文字が減る）
          // カーソルを動かしたら、入り直しの「置きかえ」はやめて、今までどおり途中を直す
          const next = moveCaret(t.client.text, caretTail, -steps)
          if (next !== caretTail || reentry) {
            caretTail = next
            reentry = false
            notify()
          }
        }}
        onPointerUp={(e) => {
          pointerAt.current = performance.now()
          const t = touches.current.get(e.pointerId)
          // 押したキーの上か、そのまわりで離したら打つ（少しすべっても打つ。大きくずらして離したら、取り消し）
          const on = t !== undefined && releasedOnKey(t.box, e.clientX, e.clientY)
          // 打たなかった押しを残す（⌫ の長押しで全部消したあとは、打たなくて正しいので残さない）
          if (t && t.key !== 'BS' && (t.spent || !on)) {
            miss(t.spent ? 'cursor' : 'far', t.key, performance.now() - t.startAt, e.clientX - t.startX, e.clientY - t.startY)
          }
          finishTouch(e.pointerId, on)
        }}
        onPointerCancel={(e) => {
          pointerAt.current = performance.now()
          const t = touches.current.get(e.pointerId)
          if (t && !t.spent) miss('cancel', t.key, performance.now() - t.startAt, e.clientX - t.startX, e.clientY - t.startY)
          finishTouch(e.pointerId, false)
        }}
      >
        {/* キーのまわり（左右の余白、上のすき間、いちばん下の段と下の帯のボタンとのあいだ）も、キーを押したものとして受ける。
            前は、いちばん下の段を11px下にずれて押すと、キーの板の外（下の帯）に当たって欄からフォーカスが外れ、キーが閉じていた（docs/plan.md 6章74） */}
        <div aria-hidden="true" className="absolute -inset-x-3 -top-5 -bottom-[19px] -z-10" />
        {KEYS.map(({ key, label, tone }) => (
          <button
            key={key}
            type="button"
            data-key={key}
            aria-label={key === 'BS' ? '1文字消す（長押しで全部消す）' : undefined}
            onClick={() => {
              // 指で押したときは、離した知らせ（上の onPointerUp）でもう受けている。ここで打つのは、指の知らせが来ない押し方（読み上げの操作など）だけ
              if (performance.now() - pointerAt.current < CLICK_AFTER_POINTER_MS) return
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
