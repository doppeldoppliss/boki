/**
 * 打ちかけの式を、解答・提出の前に答えにする（docs/plan.md 6章60）。
 * スマホでは、下の「解答する」を押しても金額の欄からフォーカスが外れないことがあり、そのままだと式になる前の数で採点してしまうため。
 * 欄（AmountInput）がこの知らせを受けて、式の答えを入れる。
 */
export const SETTLE_EVENT = 'boki:settle-formula'

export type SettleResult = 'none' | 'committed' | 'blocked'

export interface SettleDetail {
  result?: SettleResult
}

/**
 * フォーカスのある金額の欄に打ちかけの式があれば、答えを入れる。
 * committed：入れた（画面に入るのは次の描画なので、採点は setTimeout で少し遅らせる）。
 * blocked：式が途中・割り切れない（欄にその知らせが出ている。採点しない）。none：式はない。
 */
export function settleActiveFormula(): SettleResult {
  if (typeof document === 'undefined') return 'none'
  const el = document.activeElement
  if (!(el instanceof HTMLInputElement) || el.dataset.amount === undefined) return 'none'
  const detail: SettleDetail = {}
  el.dispatchEvent(new CustomEvent<SettleDetail>(SETTLE_EVENT, { detail }))
  return detail.result ?? 'none'
}

/** 打ちかけの式を答えにしてから、action を呼ぶ（式が途中なら呼ばない） */
export function afterSettling(action: () => void): void {
  const settled = settleActiveFormula()
  if (settled === 'blocked') return
  if (settled === 'committed') window.setTimeout(action, 0)
  else action()
}
