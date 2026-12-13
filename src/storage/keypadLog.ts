// スマホの金額のキーで「押したのに打たなかった押し」の記録（不具合の調べ用。docs/plan.md 6章79）。
// 学習記録ではないので、書き出し・同期の対象にせず、この端末の localStorage に置く（uiPrefs と同じ）。
import { type KeypadMiss, parseKeypadMisses } from '../components/keypadTaps'

const KEY = 'boki2.keypadMisses'
/** 残す数（新しいものから） */
export const KEYPAD_MISS_LIMIT = 40

export function loadKeypadMisses(): KeypadMiss[] {
  try {
    return parseKeypadMisses(window.localStorage.getItem(KEY))
  } catch {
    return []
  }
}

export function logKeypadMiss(miss: KeypadMiss): void {
  try {
    const list = [...loadKeypadMisses(), miss].slice(-KEYPAD_MISS_LIMIT)
    window.localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    // 残せなくても、キーの動きは変えない
  }
}

export function clearKeypadMisses(): void {
  try {
    window.localStorage.removeItem(KEY)
  } catch {
    // 消せなくても何もしない
  }
}
