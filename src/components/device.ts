// 「どんな端末か」と「答えを入れられる欄か」の決め方を、ここ1か所にまとめる。
// 画面ごとに別々に書いていたら、PCで窓を細くするとキーボードで打てなくなったり（docs/plan.md 6章60⑥）、
// 大問の「この欄へ」でスマホの金額の欄に入れなかったりした。決め方を変えるときは、ここだけを直す。
import { useEffect, useState } from 'react'

/** 幅768px以上（PC・タブレット） */
const WIDE_QUERY = '(min-width: 768px)'
/** 指で操作する端末（スマホ・タブレット） */
const TOUCH_QUERY = '(pointer: coarse)'
/** マウスとキーボードで操作する端末（PC） */
const KEYBOARD_QUERY = '(hover: hover) and (pointer: fine)'

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mql = window.matchMedia(query)
    const onChange = () => setMatches(mql.matches)
    onChange()
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [query])
  return matches
}

/** 幅768px以上（PC・タブレット）かどうか。狭い画面だけ、金額の欄にアプリのキーを出す */
export function useWideScreen(): boolean {
  return useMediaQuery(WIDE_QUERY)
}

/**
 * 指で操作する端末か（スマホ・タブレット）。アプリの金額のキーは、幅が狭く、かつ指で操作する端末だけで使う。
 * PCで窓を細くしたときは、これまでどおりキーボードで打つ（幅だけで決めていたら、キーボードで打てなくなっていた。2026-12-11。docs/plan.md 6章60）
 */
export function useTouchScreen(): boolean {
  return useMediaQuery(TOUCH_QUERY)
}

/**
 * マウスとキーボードで操作する端末か（PC）。入力欄に自動でカーソルを置いてよいかを決める。
 * スマホで置くと、端末のキーボードやアプリのキーが勝手に出て、問題文を隠す
 */
export function usesKeyboard(): boolean {
  return window.matchMedia(KEYBOARD_QUERY).matches
}

/**
 * 答えを入れられる入力欄。採点後の読み取り専用の欄はのぞく。
 * スマホでアプリのキーで打つ欄（data-keypad）は readonly だが、答えを入れる欄として数える（docs/plan.md 6章59）
 */
export const OPEN_INPUT_SELECTOR = 'input:not([readonly]), input[data-keypad]'
/** 答えを入れられる金額・数値の欄 */
export const OPEN_AMOUNT_SELECTOR = 'input[data-amount]:not([readonly]), input[data-amount][data-keypad]'

/** 答えを入れられる欄か（OPEN_INPUT_SELECTOR と同じ決め方） */
export function isOpenInput(el: HTMLInputElement): boolean {
  return !el.readOnly || el.dataset.keypad !== undefined
}

/** 押したときに、自分の動きをするもの（ここを押したら、まわりの欄には入らない） */
const OWN_ACTION = 'button:not(:disabled), input, select, textarea, a[href], label, summary, [role="button"], [data-own-tap]'

/**
 * 欄のまわり（同じ行の余白・単位の「円」・見出し・出していない「×」の場所）を押しても、その欄に入るようにする（2026-12-14 本人の報告
 * 「入力が受け付けられない事がある」。docs/plan.md 6章78）。欄そのものは幅96〜144px・高さ48pxで、行の残りは押しても何も起きなかった。
 * 欄を囲む要素に {...tapToInput} と付ける。ボタン・欄そのものを押したときは、その動きにまかせる。
 * 囲みの中で、欄に入れたくない所（別のボタンの並びとその案内など）には data-own-tap を付ける。
 * iPhone は押せる要素を押すと灰色に光るので、囲む要素に TAP_TO_INPUT_CLASS も付ける
 */
export const TAP_TO_INPUT_CLASS = '[-webkit-tap-highlight-color:transparent]'
export const tapToInput = {
  // 押し下げで、いま打っている欄からフォーカスが外れないように（外れると、スマホの金額のキーが一度閉じる）
  onMouseDown(e: { target: EventTarget | null; currentTarget: HTMLElement; preventDefault: () => void }): void {
    if (ownInput(e) !== null) e.preventDefault()
  },
  onClick(e: { target: EventTarget | null; currentTarget: HTMLElement }): void {
    const input = ownInput(e)
    if (!input) return
    input.focus({ preventScroll: true })
    // スマホのアプリのキーは、欄の「押した」で出す（AmountInput）
    input.click()
  },
}

/** 押した所が「欄のまわり」なら、入る欄。ボタンや欄そのものを押した・答えを入れられる欄がない（採点後）なら null */
function ownInput(e: { target: EventTarget | null; currentTarget: HTMLElement }): HTMLInputElement | null {
  const at = e.target instanceof Element ? e.target : null
  if (!at || at.closest(OWN_ACTION)) return null
  return e.currentTarget.querySelector<HTMLInputElement>(OPEN_INPUT_SELECTOR)
}
