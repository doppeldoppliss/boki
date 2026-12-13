// 画面の下に固定で出す物（スマホの金額のキー。2026-12-13 までは電卓も）に隠れた欄までスクロールできるよう、ページの下に足す余白。
// 電卓とキーがそれぞれ「前の値」を覚えて戻すと、両方を開け閉めしたときに順番が逆になって余白が残ったり消えたりしたので、
// 1か所で持ち、出している物のうちいちばん大きい余白を付ける（2026-12-11。docs/plan.md 6章59）
const spaces = new Map<string, number>()

/** owner の余白（rem）を決める。null で外す */
export function setBottomSpace(owner: string, rem: number | null): void {
  if (rem === null) spaces.delete(owner)
  else spaces.set(owner, rem)
  const max = Math.max(0, ...spaces.values())
  document.body.style.paddingBottom = max > 0 ? `${max}rem` : ''
}
