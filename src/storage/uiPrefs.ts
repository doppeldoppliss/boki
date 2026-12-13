// 画面の見た目の設定（案内を閉じたかなど）。学習記録ではないので、書き出し・クラウド同期の対象にせず、
// この端末の localStorage に置く。画面からはこの関数だけを使う。
import type { SetPart } from '../domain/types'

const PREFIX = 'boki2.ui.'

export interface UiPrefs {
  /** 記録を最後に書き出した学習日（YYYY-MM-DD）。まだなら null */
  lastExportDay: string | null
  /** ホーム画面への追加の案内を閉じたか */
  installHintClosed: boolean
  /** 大問まるごとの一覧で、最後に選んだ大問（all はすべて） */
  drillPart: SetPart | 'all'
}

const DEFAULTS: UiPrefs = { lastExportDay: null, installHintClosed: false, drillPart: 'all' }

export function loadUiPref<K extends keyof UiPrefs>(key: K): UiPrefs[K] {
  try {
    const raw = window.localStorage.getItem(PREFIX + key)
    return raw === null ? DEFAULTS[key] : (JSON.parse(raw) as UiPrefs[K])
  } catch {
    return DEFAULTS[key]
  }
}

export function saveUiPref<K extends keyof UiPrefs>(key: K, value: UiPrefs[K]): void {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    // 保存できない（プライベートブラウズなど）ときは、その場かぎりの設定になるだけなので何もしない
  }
}
