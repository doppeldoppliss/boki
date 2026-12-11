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

/** 幅768px以上（PC・タブレット）かどうか。電卓を、動かせる・大きさを変えられる窓にする */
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
