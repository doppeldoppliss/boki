// 数値問題の「向き」の見せ方。データ（Direction）は変えず、表示だけを決める。
// 差異（ラベルに「差異」を含む値）は、教科書が使う「不利差異／有利差異」を先に出し、借方・貸方をそえる（docs/plan.md 6章37）。
// 原価の差異では、借方差異が不利差異、貸方差異が有利差異になる。
import type { Direction } from './types'

const VARIANCE_WORD: Partial<Record<Direction, string>> = { 借方: '不利', 貸方: '有利' }

/** ボタンに出す文字。sub は小さく添える文字（差異のときの借方・貸方） */
export function directionParts(label: string, direction: Direction): { main: string; sub?: string } {
  const word = label.includes('差異') ? VARIANCE_WORD[direction] : undefined
  return word === undefined ? { main: direction } : { main: word, sub: direction }
}

/** 文の中に出す文字（例：「不利・借方」「貸方」） */
export function directionText(label: string, direction: Direction): string {
  const { main, sub } = directionParts(label, direction)
  return sub === undefined ? main : `${main}・${sub}`
}
