// @vitest-environment jsdom
// 大問まるごとの画面で、2台で使ったときに途中の答え・提出した結果が消えないことを固定する（docs/plan.md 6章90）
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installLayout, setDevice } from '../components/testing/amountHarness'
import { createMemoryRepo } from '../components/testing/memoryRepo'
import { setById } from '../data'
import type { ExamAttempt } from '../domain/records'
import type { QuestionResponse } from '../domain/scoring'
import { SYNCED_EVENT } from '../storage/gistSync'
import { ExamPlayScreen } from './ExamPlayScreen'

const store = vi.hoisted(() => ({ repo: null as unknown }))
vi.mock('../storage', () => ({
  get repo() {
    return store.repo
  },
}))
const repo = createMemoryRepo()
store.repo = repo

const SET = 'S1-001'
const ids = setById.get(SET)!.questions.map((q) => q.id)
const answer = (account: string, amount: number): QuestionResponse => ({ type: 'journal', debit: [{ account, amount }], credit: [{ account: null, amount: null }] })
const old: ExamAttempt = {
  uid: 'e1',
  kind: 'drill',
  targetId: SET,
  revs: { [SET]: 1 },
  attemptNo: 1,
  startedAt: '2026-12-22T01:00:00.000Z',
  updatedAt: '2026-12-22T01:05:00.000Z',
  elapsedMs: 300_000,
  pauses: 0,
  responses: { [ids[0]!]: answer('現金', 1) },
}
/** もう一方の端末で先に進めた記録 */
const ahead: ExamAttempt = {
  ...old,
  updatedAt: '2026-12-22T02:00:00.000Z',
  elapsedMs: 600_000,
  responses: { [ids[0]!]: answer('現金', 111), [ids[1]!]: answer('現金', 222) },
}
const finished: ExamAttempt = { ...ahead, updatedAt: '2026-12-22T02:10:00.000Z', finishedAt: '2026-12-22T02:10:00.000Z' }

const step = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const wait = async (ms: number) => {
  await step(0)
  await step(0)
  await step(ms)
}
const amounts = () => [...document.querySelectorAll<HTMLInputElement>('input[data-amount]')]
const stored = () => repo.data.examAttempts.find((e) => e.uid === 'e1')

async function open(attempt: ExamAttempt) {
  repo.data.examAttempts = [attempt]
  render(
    <MemoryRouter initialEntries={[`/exam/play?kind=drill&id=${SET}`]}>
      <Routes>
        <Route path="/exam/play" element={<ExamPlayScreen />} />
        <Route path="*" element={<p>ほかの画面</p>} />
      </Routes>
    </MemoryRouter>,
  )
  await wait(100)
}
async function resume() {
  fireEvent.click(screen.getByRole('button', { name: /続きから/ }))
  await wait(1000)
}
/** 同期で、もう一方の端末の記録が入った */
async function synced(attempt: ExamAttempt) {
  repo.data.examAttempts = [attempt]
  act(() => void window.dispatchEvent(new Event(SYNCED_EVENT)))
  await wait(1000)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-22T12:00:00+09:00'))
  setDevice('pc')
  installLayout()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  Element.prototype.scrollIntoView = vi.fn()
  class NoObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', NoObserver)
  vi.stubGlobal('CSS', { escape: (s: string) => s })
  vi.stubGlobal('jest', { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) })
  repo.reset()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('2台で使ったとき', () => {
  it('開いて閉じただけでは、保存した日時を変えない（時計だけ進める）', async () => {
    await open(old)
    await resume()
    cleanup()
    await wait(100)
    expect(stored()!.updatedAt).toBe(old.updatedAt)
    expect(stored()!.elapsedMs).toBeGreaterThan(old.elapsedMs)
    expect(stored()!.responses).toEqual(old.responses)
  })

  it('答えを入れたら、日時も進めて保存する', async () => {
    await open(old)
    await resume()
    fireEvent.change(amounts()[0]!, { target: { value: '777' } })
    await wait(1000)
    expect(stored()!.updatedAt > ahead.updatedAt).toBe(true)
    expect(stored()!.responses[ids[0]!]).toMatchObject({ debit: [{ amount: 777 }] })
  })

  it('説明の画面を開いているあいだに進んだ答えが入ったら、「続きから解く」はその答えから始める', async () => {
    await open(old)
    repo.data.examAttempts = [ahead]
    await resume()
    expect(amounts()[0]!.value).toBe('111')
    cleanup()
    await wait(100)
    expect(stored()!.responses).toEqual(ahead.responses)
  })

  it('まだ何も入れていないうちに同期で入ったら、進んでいる答えに切りかえる', async () => {
    await open(old)
    await resume()
    expect(amounts()[0]!.value).toBe('1')
    await synced(ahead)
    expect(amounts()[0]!.value).toBe('111')
    cleanup()
    await wait(100)
    expect(stored()!.responses).toEqual(ahead.responses)
  })

  it('もう一方の端末で提出していたら、結果の画面に移り、提出した記録を途中の記録で上書きしない', async () => {
    await open(old)
    await resume()
    await synced(finished)
    expect(amounts().every((i) => i.readOnly)).toBe(true)
    expect(stored()).toEqual(finished)
  })
})

describe('第1問の Enter', () => {
  it('問1を直して Enter を押しても、開いている問2の科目の欄は閉じない', async () => {
    const q1: QuestionResponse = { type: 'journal', debit: [{ account: '現金', amount: 100 }], credit: [{ account: '売上', amount: 100 }] }
    await open({ ...old, responses: { [ids[0]!]: q1 } })
    await resume()
    const pickers = () => document.querySelectorAll('[data-account-picker]')
    const last = amounts()[1]!
    act(() => last.focus())
    fireEvent.keyDown(last, { key: 'Enter' })
    await wait(100)
    expect(pickers()).toHaveLength(1)
    act(() => last.focus())
    fireEvent.keyDown(last, { key: 'Enter' })
    await wait(100)
    expect(pickers()).toHaveLength(1)
    expect(pickers()[0]!.contains(document.activeElement)).toBe(true)
  })
})
