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

/** キーとキーのすき間（6px）を押しても、いちばん近いキーとして受ける幅（px） */
export const KEY_GAP_REACH_PX = 6
/** 押したキーからこれより遠くで指を離したら、打たない（押しまちがいを、指をずらして取り消せるように。キーの高さの半分ほど）（px） */
export const RELEASE_REACH_PX = 24

/** 点から四角までの距離（中なら 0） */
export function distanceToBox(box: Box, x: number, y: number): number {
  const dx = Math.max(box.left - x, 0, x - box.right)
  const dy = Math.max(box.top - y, 0, y - box.bottom)
  return Math.hypot(dx, dy)
}

/** 押した点にあるキー。キーの外でも、reach までの近さならいちばん近いキー（すき間を押したとき）。なければ null */
export function nearestKey<T>(keys: readonly { key: T; box: Box }[], x: number, y: number, reach = KEY_GAP_REACH_PX): T | null {
  let best: { key: T; distance: number } | null = null
  for (const { key, box } of keys) {
    const distance = distanceToBox(box, x, y)
    if (distance <= reach && (best === null || distance < best.distance)) best = { key, distance }
  }
  return best === null ? null : best.key
}

/** 指を離した点が、押したキーの上か、そのまわり（reach まで）か。そうなら打つ */
export function releasedOnKey(box: Box, x: number, y: number, reach = RELEASE_REACH_PX): boolean {
  return distanceToBox(box, x, y) <= reach
}
