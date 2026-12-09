import type { KeyboardEvent } from 'react'
import type { Direction } from '../domain/types'

/**
 * 向き（借方/貸方、益/損）のボタンのキー操作（PCでキーボードだけで解けるように。2026-12-09 本人の希望。docs/plan.md 6章53）。
 * ← →：左・右の向きを選んで、そのボタンに移る。Enter：いまのボタンの向きを選んで、次の欄へ進む（confirm）。
 * 数字キーは電卓が受けるので使わない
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
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    const index = e.key === 'ArrowLeft' ? 0 : 1
    select(options[index])
    ;(e.currentTarget.parentElement?.children[index] as HTMLElement | undefined)?.focus()
    return
  }
  if (e.key === 'Enter') {
    e.preventDefault()
    select(own)
    // 選んだ向きが画面に入ってから進む（最後の欄なら「解答する」が、選んだ向きで採点するように）
    if (confirm) window.setTimeout(confirm, 0)
  }
}

/** 向きのボタンにフォーカスがあるときだけ、PCで出すキーの案内（まとまりに peer を付け、そのすぐ後ろに置く） */
export const DIRECTION_HINT_CLASS = 'hidden text-[11px] text-slate-500 pointer-fine:peer-focus-within:inline'

/** 向きのボタンのまとまりで、選んでいるボタン（なければ左）にフォーカスを移す */
export function focusDirection(group: Element | null): void {
  const button = group?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]') ?? group?.querySelector<HTMLButtonElement>('button')
  button?.focus()
}
