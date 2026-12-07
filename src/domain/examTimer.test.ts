import { describe, expect, it } from 'vitest'
import {
  elapsedOf,
  formatClock,
  formatMinutes,
  initialTimer,
  pauseTimer,
  remainingOf,
  resumeTimer,
  stopTimer,
} from './examTimer'

describe('時計', () => {
  it('進めているあいだだけ時間が進み、止めた回数を数える', () => {
    let t = resumeTimer(initialTimer, 1_000)
    expect(elapsedOf(t, 61_000)).toBe(60_000)
    t = pauseTimer(t, 61_000)
    expect(t.pauses).toBe(1)
    // 止まっているあいだは進まない
    expect(elapsedOf(t, 999_000)).toBe(60_000)
    t = resumeTimer(t, 1_000_000)
    expect(elapsedOf(t, 1_030_000)).toBe(90_000)
  })

  it('進めているときに resume しても始まりの時刻は変わらない。止まっているときに pause しても数えない', () => {
    const t = resumeTimer(initialTimer, 0)
    expect(resumeTimer(t, 5_000)).toBe(t)
    expect(pauseTimer(initialTimer, 5_000)).toBe(initialTimer)
  })

  it('提出（stop）は中断に数えない', () => {
    const t = stopTimer(resumeTimer(initialTimer, 0), 10_000)
    expect(t).toEqual({ elapsedMs: 10_000, runningSince: null, pauses: 0 })
  })

  it('残り時間は0より小さくならない', () => {
    const t = resumeTimer(initialTimer, 0)
    expect(remainingOf(t, 60_000, 90)).toBe(89 * 60_000)
    expect(remainingOf(t, 100 * 60_000, 90)).toBe(0)
  })

  it('表示の形', () => {
    expect(formatClock(90 * 60_000)).toBe('90:00')
    expect(formatClock(61 * 60_000 + 22_100)).toBe('61:23')
    expect(formatClock(0)).toBe('0:00')
    expect(formatMinutes(83 * 60_000 + 1)).toBe('84分')
  })
})
