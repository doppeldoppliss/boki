// スマホの金額のキーで、「どのキーを押したか」「指を離したときに打つか」を決める（docs/plan.md 6章73）。画面から独立した純粋関数。
//
// 前は、キーのボタンの「クリック」の知らせで打っていた。iPhone は、次のときにクリックを知らせない（押したのに打てない）：
// - 前の指を離す前に、次の指が着いた（両手の親指で速く打つとき）
// - 押しているあいだに指が少しすべった
// - キーとキーのすき間を押した
// そこで、指が着いた・離れたという知らせ（ポインター）を自分で受けて、打つかどうかを決める

/** 画面の上の四角（キーの位置） */
export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/**
 * キーの外（キーとキーのすき間、キーの左右・上の余白、いちばん下の段と下の帯のボタンとのあいだ）を押しても、いちばん近いキーとして受ける幅（px）。
 * 2026-12-13、6px から広げた（docs/plan.md 6章74）。いちばん下の段のキーを11px下にずれて押すと、キーの板の外に当たって、キーが閉じていた
 */
export const KEY_REACH_PX = 20
/** 押したキーからこれより遠くで指を離したら、打たない（押しまちがいを、指をずらして取り消せるように。キーの高さの半分ほど）（px） */
export const RELEASE_REACH_PX = 24

/** 点から四角までの距離（中なら 0） */
export function distanceToBox(box: Box, x: number, y: number): number {
  const dx = Math.max(box.left - x, 0, x - box.right)
  const dy = Math.max(box.top - y, 0, y - box.bottom)
  return Math.hypot(dx, dy)
}

/** 押した点にあるキー。キーの外でも、reach までの近さならいちばん近いキー（すき間を押したとき）。なければ null */
export function nearestKey<T>(keys: readonly { key: T; box: Box }[], x: number, y: number, reach = KEY_REACH_PX): T | null {
  let best: { key: T; distance: number } | null = null
  for (const { key, box } of keys) {
    const distance = distanceToBox(box, x, y)
    if (distance <= reach && (best === null || distance < best.distance)) best = { key, distance }
  }
  return best === null ? null : best.key
}

/** 欄からフォーカスが外れたとき、その直前に触った所 */
export interface BlurTouch {
  /** 触った点の高さ（画面の上から） */
  y: number
  /** キーの板の上の縁の高さ */
  panelTop: number
  /** キーとして受けたときの、そのキー（キーのまわりを押したときも）。キーでなければ null */
  key: string | null
  /** キーのほかの、押せる物（ボタン・リンク・ほかの欄など）の上だったか */
  onControl: boolean
}

/**
 * 欄からフォーカスが外れたのが、押しそこない（キーを打つつもりで、まわりに触った）によるものか。そうなら、キーを閉じずに欄へ戻す（docs/plan.md 6章74）。
 * - キーを押した：「入力」のあとは、アプリが欄を離すことがある（最後の欄）ので、そのまま。ほかのキーなら押しそこない
 * - 押せる物（「閉じる」「わからない」、科目の欄など）を押した：わざと押したので、そのまま
 * - それ以外：キーの板の上の縁より下（板の文字の所、下の帯の余白、押せない状態の「解答する」）なら押しそこない。上（問題文など）なら、閉じるために押した
 */
export function isStrayTouch(touch: BlurTouch): boolean {
  if (touch.key !== null) return touch.key !== 'ENTER'
  if (touch.onControl) return false
  return touch.y >= touch.panelTop
}

/**
 * キーを打ってからこの時間のうちは、キーの板の「閉じる」「＋行」を受けない（ms）。docs/plan.md 6章75。
 * 2つとも、いちばん上の段（÷・⌫）のすぐ上（すき間8px）にあり、続けて打っている途中で上にずれて当たると、キーが閉じる・行が足される。
 * わざと押すときは、打ち終えてから指を運ぶので、これより間があく（受けなかったときは、もう一度押せば受ける）
 */
export const AFTER_KEY_GUARD_MS = 400

/** 「閉じる」「＋行」を押したのが、キーを打った直後（続けて打っている途中の押しそこない）か */
export function isSlipAfterKey(now: number, keyAt: number, guard = AFTER_KEY_GUARD_MS): boolean {
  return now - keyAt < guard
}

/** 指を離した点が、押したキーの上か、そのまわり（reach まで）か。そうなら打つ */
export function releasedOnKey(box: Box, x: number, y: number, reach = RELEASE_REACH_PX): boolean {
  return distanceToBox(box, x, y) <= reach
}
