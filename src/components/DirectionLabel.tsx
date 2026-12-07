import { directionParts } from '../domain/direction'
import type { Direction } from '../domain/types'

/** 向きのボタンの文字。差異は「不利」「有利」の下に、借方・貸方を小さく出す */
export function DirectionLabel({ label, direction }: { label: string; direction: Direction }) {
  const { main, sub } = directionParts(label, direction)
  return (
    <>
      <span className="block leading-tight">{main}</span>
      {sub !== undefined && <span className="block text-[11px] leading-tight">{sub}</span>}
    </>
  )
}
