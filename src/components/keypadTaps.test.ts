import { describe, expect, it } from 'vitest'
import {
  AFTER_KEY_GUARD_MS,
  FIELD_DRAG_SLOP_PX,
  KEY_REACH_PX,
  type KeypadMiss,
  RELEASE_REACH_PX,
  describeKeypadMiss,
  distanceToBox,
  isSlipAfterKey,
  isStrayTouch,
  nearestCaretTail,
  nearestKey,
  parseKeypadMisses,
  releasedOnKey,
} from './keypadTaps'

// 幅60・高さ44のキーを、6pxのすき間で横に2つ、その下に1つ
const seven = { key: '7', box: { left: 0, top: 0, right: 60, bottom: 44 } }
const eight = { key: '8', box: { left: 66, top: 0, right: 126, bottom: 44 } }
const four = { key: '4', box: { left: 0, top: 50, right: 60, bottom: 94 } }
const keys = [seven, eight, four]

describe('distanceToBox', () => {
  it('中なら 0、外なら四角までの距離', () => {
    expect(distanceToBox(seven.box, 30, 20)).toBe(0)
    expect(distanceToBox(seven.box, 60, 44)).toBe(0)
    expect(distanceToBox(seven.box, 70, 20)).toBe(10)
    expect(distanceToBox(seven.box, 30, -5)).toBe(5)
    // 角の外は、角までの距離
    expect(distanceToBox(seven.box, 63, 48)).toBe(5)
  })
})

describe('nearestKey（押した点のキー。docs/plan.md 6章73）', () => {
  it('キーの上なら、そのキー', () => {
    expect(nearestKey(keys, 30, 20)).toBe('7')
    expect(nearestKey(keys, 100, 40)).toBe('8')
    expect(nearestKey(keys, 5, 90)).toBe('4')
  })

  it('キーとキーのすき間を押したら、いちばん近いキー', () => {
    // 7 と 8 のあいだ（60〜66）：近いほう
    expect(nearestKey(keys, 62, 20)).toBe('7')
    expect(nearestKey(keys, 65, 20)).toBe('8')
    // 7 と 4 のあいだ（44〜50）
    expect(nearestKey(keys, 30, 46)).toBe('7')
    expect(nearestKey(keys, 30, 49)).toBe('4')
  })

  it('キーのまわりの余白（左右・上・下の帯とのあいだ）を押しても、いちばん近いキー（docs/plan.md 6章74）', () => {
    // 4 の19px下（下の帯のボタンの手前まで）
    expect(nearestKey(keys, 30, 94 + 19)).toBe('4')
    // 7 の左の余白、上の余白
    expect(nearestKey(keys, -12, 20)).toBe('7')
    expect(nearestKey(keys, 100, -6)).toBe('8')
  })

  it('どのキーからも遠ければ null', () => {
    expect(nearestKey(keys, 126 + KEY_REACH_PX + 1, 20)).toBeNull()
    expect(nearestKey(keys, 100, 80)).toBeNull()
    expect(nearestKey([], 10, 10)).toBeNull()
  })
})

describe('releasedOnKey（指を離したときに打つか。docs/plan.md 6章73）', () => {
  it('押したキーの上や、少しすべった先で離したら打つ', () => {
    expect(releasedOnKey(seven.box, 30, 20)).toBe(true)
    // となりのキーの上まですべっても、押したキーを打つ
    expect(releasedOnKey(seven.box, 60 + RELEASE_REACH_PX, 20)).toBe(true)
    expect(releasedOnKey(seven.box, 30, 44 + 20)).toBe(true)
  })

  it('大きくずらして離したら打たない（押しまちがいの取り消し）', () => {
    expect(releasedOnKey(seven.box, 60 + RELEASE_REACH_PX + 1, 20)).toBe(false)
    expect(releasedOnKey(seven.box, 30, 44 + 40)).toBe(false)
  })
})

describe('isStrayTouch（欄からフォーカスが外れたのが、押しそこないか。docs/plan.md 6章74）', () => {
  const panelTop = 490

  it('数字・記号・⌫ のキーを押したあとに外れたら、押しそこない（キーを閉じない）', () => {
    expect(isStrayTouch({ y: 700, panelTop, key: '0', onControl: false })).toBe(true)
    expect(isStrayTouch({ y: 560, panelTop, key: 'BS', onControl: false })).toBe(true)
  })

  it('「入力」のあとは、アプリが欄を離すことがあるので、そのまま', () => {
    expect(isStrayTouch({ y: 710, panelTop, key: 'ENTER', onControl: false })).toBe(false)
  })

  it('押せる物（「閉じる」「わからない」、科目の欄など）を押したなら、そのまま', () => {
    expect(isStrayTouch({ y: 510, panelTop, key: null, onControl: true })).toBe(false)
    expect(isStrayTouch({ y: 780, panelTop, key: null, onControl: true })).toBe(false)
  })

  it('キーの板の上の縁より下の、押せない所（板の文字、下の帯の余白、押せない状態の「解答する」）なら押しそこない', () => {
    expect(isStrayTouch({ y: 500, panelTop, key: null, onControl: false })).toBe(true)
    expect(isStrayTouch({ y: 775, panelTop, key: null, onControl: false })).toBe(true)
    expect(isStrayTouch({ y: panelTop, panelTop, key: null, onControl: false })).toBe(true)
  })

  it('板より上（問題文など）を押したなら、閉じるために押した', () => {
    expect(isStrayTouch({ y: 489, panelTop, key: null, onControl: false })).toBe(false)
    expect(isStrayTouch({ y: 200, panelTop, key: null, onControl: false })).toBe(false)
  })
})

describe('isSlipAfterKey（「閉じる」「＋行」を、キーを打った直後は受けない。docs/plan.md 6章75）', () => {
  it('キーを打った直後（続けて打っている途中）なら、押しそこない', () => {
    expect(isSlipAfterKey(1000, 1000)).toBe(true)
    expect(isSlipAfterKey(1000 + AFTER_KEY_GUARD_MS - 1, 1000)).toBe(true)
  })

  it('間があけば、わざと押した', () => {
    expect(isSlipAfterKey(1000 + AFTER_KEY_GUARD_MS, 1000)).toBe(false)
    expect(isSlipAfterKey(5000, 1000)).toBe(false)
  })

  it('まだ何も打っていなければ、わざと押した', () => {
    expect(isSlipAfterKey(100, -Infinity)).toBe(false)
  })
})

describe('打たなかった押しの記録（docs/plan.md 6章79）', () => {
  const base: KeypadMiss = { at: 1, reason: 'far', key: '7', holdMs: 200, dx: -30, dy: 2 }

  it('理由ごとに、読める文にする', () => {
    expect(describeKeypadMiss(base)).toBe('「7」：押したキーから離れた所で指を離した（0.20秒、左へ30px・下へ2px）')
    expect(describeKeypadMiss({ ...base, reason: 'cursor', holdMs: 550, dx: 14, dy: 0 })).toBe(
      '「7」：長押しのあと左右に動いたので、カーソル移動として受けた（0.55秒、右へ14px）',
    )
    expect(describeKeypadMiss({ ...base, reason: 'cancel', key: 'BS', holdMs: 120, dx: 0, dy: 0 })).toBe('「⌫」：端末が押しを取り消した（0.12秒、動かず）')
    expect(describeKeypadMiss({ ...base, reason: 'no-focus', key: 'ENTER' })).toBe('「入力」：打つ欄が選ばれていなかった')
    expect(describeKeypadMiss({ ...base, reason: 'guard', key: 'C', holdMs: 150 })).toBe('「C」：キーを打った直後だったので受けなかった（0.15秒あと）')
    expect(describeKeypadMiss({ ...base, reason: 'outside', key: '', holdMs: 0, dx: 40, dy: -25 })).toBe(
      'キーの外を押した（キーの並びの左上から、右へ40px・上へ25pxの所）',
    )
  })

  it('端末に残した記録を読む。形のちがうもの・こわれた文字は捨てる', () => {
    expect(parseKeypadMisses(null)).toEqual([])
    expect(parseKeypadMisses('こわれている')).toEqual([])
    expect(parseKeypadMisses('{"at":1}')).toEqual([])
    expect(parseKeypadMisses(JSON.stringify([base, { ...base, reason: 'unknown' }, { at: 'x' }, null]))).toEqual([base])
  })
})

describe('nearestCaretTail（欄の数字を押した所の、カーソルの位置。docs/plan.md 6章85）', () => {
  // 「8,000」：数字1つ9px、カンマ4px。カーソルの右にある文字の幅（右から 0・0・0・,8 の順に増える）
  const widths = [0, 9, 18, 27, 40]

  it('押した所にいちばん近い位置を返す', () => {
    expect(nearestCaretTail(widths, 0)).toBe(0)
    expect(nearestCaretTail(widths, 4)).toBe(0)
    expect(nearestCaretTail(widths, 5)).toBe(1)
    expect(nearestCaretTail(widths, 9)).toBe(1)
    expect(nearestCaretTail(widths, 20)).toBe(2)
    expect(nearestCaretTail(widths, 24)).toBe(3)
    expect(nearestCaretTail(widths, 35)).toBe(4)
  })

  it('文字の右端より右を押したらいちばん右、左端より左を押したらいちばん左', () => {
    expect(nearestCaretTail(widths, -30)).toBe(0)
    expect(nearestCaretTail(widths, 120)).toBe(4)
  })

  it('空の欄は、いつもいちばん右', () => {
    expect(nearestCaretTail([0], 50)).toBe(0)
  })

  it('なぞりとみる幅は、1字の幅（約9px）より小さい', () => {
    expect(FIELD_DRAG_SLOP_PX).toBeLessThan(9)
  })
})
