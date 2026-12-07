// 模試・大問まるごとの時計（docs/plan.md 6章28）。画面を開いているあいだだけ進める。純粋関数。
// 画面が隠れたら止め（中断の回数を数える）、戻ったら続きから進める。

export interface TimerState {
  /** 止めるまでに進んだ時間の合計（ミリ秒） */
  elapsedMs: number
  /** 進めているときは、進め始めた時刻（ミリ秒）。止まっているときは null */
  runningSince: number | null
  /** 途中で止めた回数（画面を閉じた・隠れた回数） */
  pauses: number
}

export const MOCK_MINUTES = 90

export const initialTimer: TimerState = { elapsedMs: 0, runningSince: null, pauses: 0 }

/** 時計を進める（すでに進めていれば何もしない） */
export function resumeTimer(s: TimerState, now: number): TimerState {
  return s.runningSince !== null ? s : { ...s, runningSince: now }
}

/** 時計を止める。進めていたなら中断の回数を1つ増やす */
export function pauseTimer(s: TimerState, now: number): TimerState {
  if (s.runningSince === null) return s
  return { elapsedMs: s.elapsedMs + Math.max(0, now - s.runningSince), runningSince: null, pauses: s.pauses + 1 }
}

/** 提出のとき：中断に数えずに止める */
export function stopTimer(s: TimerState, now: number): TimerState {
  if (s.runningSince === null) return s
  return { ...s, elapsedMs: s.elapsedMs + Math.max(0, now - s.runningSince), runningSince: null }
}

export function elapsedOf(s: TimerState, now: number): number {
  return s.elapsedMs + (s.runningSince !== null ? Math.max(0, now - s.runningSince) : 0)
}

/** 残り時間（ミリ秒）。時間切れのあとは0 */
export function remainingOf(s: TimerState, now: number, minutes: number): number {
  return Math.max(0, minutes * 60_000 - elapsedOf(s, now))
}

/** 「61:23」の形（残り時間の表示）。端数の秒は切り上げる */
export function formatClock(ms: number): string {
  const totalSeconds = Math.ceil(ms / 1000)
  const m = Math.floor(totalSeconds / 60)
  const sec = totalSeconds % 60
  return `${m}:${String(sec).padStart(2, '0')}`
}

/** 「84分」の形（かかった時間の表示）。1分未満は切り上げる */
export function formatMinutes(ms: number): string {
  return `${Math.ceil(ms / 60_000)}分`
}
