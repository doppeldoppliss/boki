import { describe, expect, it } from 'vitest'
import { KEY_GAP_REACH_PX, RELEASE_REACH_PX, distanceToBox, nearestKey, releasedOnKey } from './keypadTaps'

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

  it('どのキーからも遠ければ null', () => {
    expect(nearestKey(keys, 126 + KEY_GAP_REACH_PX + 1, 20)).toBeNull()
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
