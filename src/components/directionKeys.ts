import type { KeyboardEvent } from 'react'
import type { Direction } from '../domain/types'

/**
 * 向き（借方/貸方、益/損）のボタンのキー操作（PCでキーボードだけで解けるように。2026-12-09 本人の希望。docs/plan.md 6章53）。
 * 1・2：左・右の向きを選んで、そのまま次の欄へ進む（confirm。最後の欄なら解答する）。科目・選択肢を数字キーで選ぶのと同じ形。
 * 向きのボタンにいるあいだは、電卓は 1・2 を取らない（Calculator.tsx）。← → と Enter でも選べる（はじめはこれだけだったが、
 * 選ぶ・進むで2回押すのが煩雑だったので、数字キーを足した。2026-12-09 本人の希望）。
 * ← →：左・右の向きを選んで、そのボタンに移る。Enter：いまのボタンの向きを選んで、次の欄へ進む（confirm）。
 */
export function onDirectionKey(
  e: KeyboardEvent<HTMLButtonElement>,
  options: readonly [Direction, Direction],
  own: Direction,
  select: (direction: Direction) => void,
  confirm?: () => void,
): void {
  // 電卓が受けたキー（計算の途中の Enter など）はさわらない
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
  if (e.key === '1' || e.key === '2') {
    e.preventDefault()
    const index = e.key === '1' ? 0 : 1
    select(options[index])
    ;(e.currentTarget.parentElement?.children[index] as HTMLElement | undefined)?.focus()
    if (confirm) window.setTimeout(confirm, 0)
    return
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    const index = e.key === 'ArrowLeft' ? 0 : 1
    select(options[index])
    ;(e.currentTarget.parentElement?.children[index] as HTMLElement | undefined)?.focus()
    return
  }
  if (e.key === 'Enter') {
    e.preventDefault()
    // まだどちらも選んでいないときの Enter は何もしない（左の向きが知らないうちに選ばれて採点されないように。
    // 2026-12-09 実際に触った点検で見つけた）。選ぶのは 1・2 か ← →
    if (!e.currentTarget.parentElement?.querySelector('[aria-pressed="true"]')) return
    select(own)
    // 選んだ向きが画面に入ってから進む（最後の欄なら「解答する」が、選んだ向きで採点するように）
    if (confirm) window.setTimeout(confirm, 0)
  }
}

/** 向きのボタンにフォーカスがあるときだけ、PCで出すキーの案内（まとまりに peer を付け、そのすぐ後ろに置く） */
export const DIRECTION_HINT_CLASS = 'hidden text-[11px] text-slate-500 pointer-fine:peer-focus-within:inline'

/** 向きのボタンの左上に小さく出す数字（1・2）。まとまりにフォーカスがあるときだけ、PCで出す（まとまりに group、ボタンに relative を付ける） */
export const DIRECTION_KEY_CLASS = 'pointer-events-none absolute top-0.5 left-0.5 hidden rounded border border-current/40 px-0.5 font-sans text-[9px] leading-none font-normal opacity-80 pointer-fine:group-focus-within:block'

export const DIRECTION_HINT_TEXT = '1・2 で選んで次へ'

/** 向きのボタンのまとまりで、選んでいるボタン（なければ左）にフォーカスを移す */
export function focusDirection(group: Element | null): void {
  const button = group?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]') ?? group?.querySelector<HTMLButtonElement>('button')
  button?.focus()
}
