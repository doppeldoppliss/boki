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

/**
 * 押したのに打たなかった押し（不具合の調べ用。2026-12-14 本人の報告「電卓状のキーで、時折入力が受け付けられない」。docs/plan.md 6章79）。
 * iPhone の実機でしか起きず、開発用の画面では再現できないので、端末に残して記録の画面で見る
 * - cancel：端末が押しを取り消した（ページの動きやシステムの操作に取られた）
 * - far：押したキーから RELEASE_REACH_PX より離れて指を離した
 * - cursor：長押しのあと左右に動いたので、カーソル移動として受けた
 * - no-focus：打つ欄にフォーカスがなかった
 * - guard：キーを打った直後の「C」「＋行」「閉じる」
 * - outside：キーの外（キーの上の文字の所、下の帯の余白など）を押した
 */
export type KeypadMissReason = 'cancel' | 'far' | 'cursor' | 'no-focus' | 'guard' | 'outside'

export interface KeypadMiss {
  /** 起きた時刻（Date.now()） */
  at: number
  reason: KeypadMissReason
  /** 押したキー（outside は空） */
  key: string
  /** 押していた時間（ms）。分からないときは 0 */
  holdMs: number
  /** 押した所から離した所まで（px）。outside は、キーの並びの左上から見た押した所（上・左はマイナス） */
  dx: number
  dy: number
}

const MISS_REASONS: readonly KeypadMissReason[] = ['cancel', 'far', 'cursor', 'no-focus', 'guard', 'outside']

/** 端末に残した記録を読む（形のちがうものは捨てる） */
export function parseKeypadMisses(raw: string | null): KeypadMiss[] {
  if (raw === null) return []
  try {
    const list: unknown = JSON.parse(raw)
    if (!Array.isArray(list)) return []
    return list.filter((m): m is KeypadMiss => {
      if (typeof m !== 'object' || m === null) return false
      const o = m as Record<string, unknown>
      return (
        typeof o.at === 'number' &&
        MISS_REASONS.includes(o.reason as KeypadMissReason) &&
        typeof o.key === 'string' &&
        typeof o.holdMs === 'number' &&
        typeof o.dx === 'number' &&
        typeof o.dy === 'number'
      )
    })
  } catch {
    return []
  }
}

/** 動いた向きと幅（「右へ14px・上へ2px」。動いていなければ「動かず」） */
function moved(dx: number, dy: number): string {
  const parts: string[] = []
  if (Math.round(dx) !== 0) parts.push(`${dx > 0 ? '右' : '左'}へ${Math.abs(Math.round(dx))}px`)
  if (Math.round(dy) !== 0) parts.push(`${dy > 0 ? '下' : '上'}へ${Math.abs(Math.round(dy))}px`)
  return parts.length === 0 ? '動かず' : parts.join('・')
}

/** 打たなかった押しを、読める文にする（記録の画面） */
export function describeKeypadMiss(miss: KeypadMiss): string {
  const key = miss.key === 'BS' ? '⌫' : miss.key === 'ENTER' ? '入力' : miss.key
  const held = `${(miss.holdMs / 1000).toFixed(2)}秒`
  switch (miss.reason) {
    case 'cancel':
      return `「${key}」：端末が押しを取り消した（${held}、${moved(miss.dx, miss.dy)}）`
    case 'far':
      return `「${key}」：押したキーから離れた所で指を離した（${held}、${moved(miss.dx, miss.dy)}）`
    case 'cursor':
      return `「${key}」：長押しのあと左右に動いたので、カーソル移動として受けた（${held}、${moved(miss.dx, miss.dy)}）`
    case 'no-focus':
      return `「${key}」：打つ欄が選ばれていなかった`
    case 'guard':
      return `「${key}」：キーを打った直後だったので受けなかった（${held}あと）`
    case 'outside':
      return `キーの外を押した（キーの並びの左上から、${moved(miss.dx, miss.dy)}の所）`
  }
}

/**
 * 欄の数字を押した所の、カーソルの位置（docs/plan.md 6章85）。
 * widths[tail]：カーソルより右に tail 文字あるときの、カーソルの右にある文字の幅（px。tail = 0 は 0。右の文字が増えるほど大きい）。
 * fromRight：文字の右端から、押した所までの幅（px。左へ行くほど大きい。文字の右端より右を押したら負）。
 * いちばん近い位置の tail を返す（文字の左端より左を押したら、いちばん左。右端より右なら、いちばん右）
 */
export function nearestCaretTail(widths: readonly number[], fromRight: number): number {
  let best = 0
  for (let tail = 1; tail < widths.length; tail++) {
    if (Math.abs(widths[tail]! - fromRight) < Math.abs(widths[best]! - fromRight)) best = tail
  }
  return best
}

/** 欄の上で指をこれより左右に動かしたら、なぞってカーソルを動かしているとみる（px。押しただけのときの指のゆれは数えない） */
export const FIELD_DRAG_SLOP_PX = 6
