// @vitest-environment jsdom
// 一問一答の画面を本物の問題で動かし、「PCで2問目以降、数字が入力できない」と同じ症状になる道筋をふさいだことを固定する（docs/plan.md 6章90）
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installLayout, setDevice } from '../components/testing/amountHarness'
import { createMemoryRepo } from '../components/testing/memoryRepo'
import { allQuestions } from '../data'
import { NO_ENTRY } from '../domain/scoring'
import type { Question } from '../domain/types'
import { PlayScreen } from './PlayScreen'

const store = vi.hoisted(() => ({ repo: null as unknown }))
vi.mock('../storage', () => ({
  get repo() {
    return store.repo
  },
}))
const repo = createMemoryRepo()
store.repo = repo

const live = allQuestions.filter((q) => q.status === 'verified')
const pick = (test: (q: Question) => boolean): Question => {
  const q = live.find(test)
  if (!q) throw new Error('条件に合う問題がない')
  return q
}
const single = pick((q) => q.type === 'numeric' && q.answer.values.length === 1 && !q.answer.values[0]!.direction)
const directed = pick((q) => q.type === 'numeric' && q.answer.values.length === 1 && q.answer.values[0]!.direction !== undefined)
const pair = pick((q) => q.type === 'numeric' && q.answer.values.length === 2 && q.answer.values.every((v) => !v.direction))
const journal = pick((q) => q.type === 'journal' && q.answer.debit.length === 1 && q.answer.credit.length === 1 && !q.choices.includes(NO_ENTRY))
const noEntry = pick((q) => q.type === 'journal' && q.choices.includes(NO_ENTRY))

/** 答えを出してから時計を進める（performance.now も一緒に進む） */
const step = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
/** 記録の読み書きが済んで画面が出てから、さらに待つ（問題が出た直後は、押しまちがいとして受けない時間がある） */
const wait = async (ms: number) => {
  await step(0)
  await step(0)
  await step(ms)
}
const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms), delay: null })

async function open(...questions: Question[]) {
  repo.data.session = { mode: 'review', questionIds: questions.map((q) => q.id), index: 0, results: [], startedAt: new Date().toISOString() }
  render(
    <MemoryRouter>
      <PlayScreen />
    </MemoryRouter>,
  )
  await wait(1000)
}
/** 1問目を「わからない」にして、解説を出す */
async function toExplanation() {
  fireEvent.click(screen.getByRole('button', { name: /^わからない/ }))
  await wait(1000)
}
const nextButton = () => screen.getByRole('button', { name: /^次の問題へ/ })
const amounts = () => [...document.querySelectorAll<HTMLInputElement>('input[data-amount]')]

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
  vi.stubGlobal('IntersectionObserver', NoObserver)
  vi.stubGlobal('ResizeObserver', NoObserver)
  // testing-library は、時計を止めているかを jest の名前で見る（ないと、操作のあとの待ちが終わらない）
  vi.stubGlobal('jest', { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) })
  repo.reset()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('PC：次の問題に移ったあとの入力', () => {
  it('「次の問題へ」を2回クリックしても、次の問題の欄に数字が入る', async () => {
    await open(single, pair)
    await toExplanation()
    await user.click(nextButton())
    await wait(50)
    // 2回目のクリックは、同じ場所に出た「解答する」に当たる
    await user.click(screen.getByRole('button', { name: /^解答する/ }))
    await user.keyboard('500')
    expect(amounts()[0]!.value).toBe('500')
  })

  it('「次の問題へ」の Enter を2回押しても、最初の欄のまま（空のまま次の欄・向きのボタンへ進まない）', async () => {
    for (const second of [pair, directed]) {
      await open(single, second)
      await toExplanation()
      await user.keyboard('{Enter}')
      await wait(50)
      await user.keyboard('{Enter}500')
      expect(amounts()[0]!.value).toBe('500')
      cleanup()
    }
  })

  it('Enter を2回押しても、仕訳の先頭の科目は勝手に選ばれない', async () => {
    await open(single, journal)
    await toExplanation()
    await user.keyboard('{Enter}')
    await wait(50)
    await user.keyboard('{Enter}')
    expect(screen.getByRole('button', { name: /^借方1行目の勘定科目/ }).getAttribute('aria-label')).toContain('未選択')
    // 落ち着いてから押した Enter は、いつもどおり科目を選ぶ
    await wait(1000)
    await user.keyboard('{Enter}')
    expect(screen.getByRole('button', { name: /^借方1行目の勘定科目/ }).getAttribute('aria-label')).not.toContain('未選択')
  })

  it('どこにもカーソルがないときに数字を打つと、最初の空の金額の欄に入る', async () => {
    await open(pair)
    act(() => (document.activeElement as HTMLElement).blur())
    await user.keyboard('70')
    expect(amounts().map((i) => i.value)).toEqual(['70', ''])
    // 埋まっている欄は選ばない（入れた答えを消さない）
    act(() => (document.activeElement as HTMLElement).blur())
    await user.keyboard('30')
    expect(amounts().map((i) => i.value)).toEqual(['70', '30'])
    act(() => (document.activeElement as HTMLElement).blur())
    await user.keyboard('9')
    expect(amounts().map((i) => i.value)).toEqual(['70', '30'])
  })
})

describe('PC：仕訳の欄', () => {
  it('前の金額に戻って直してから Enter を押しても、次に押した番号は貸方の科目になる（金額に足されない）', async () => {
    await open(journal)
    await user.keyboard('1')
    await user.keyboard('500{Enter}')
    // 貸方の科目を選ぶ欄が開いたまま、借方の金額に戻って直す
    await user.click(amounts()[0]!)
    await user.clear(amounts()[0]!)
    await user.keyboard('700{Enter}2')
    expect(amounts()[0]!.value).toBe('700')
    expect(screen.getByRole('button', { name: /^貸方1行目の勘定科目/ }).getAttribute('aria-label')).not.toContain('未選択')
  })

  it('「仕訳なし」から別の科目に変えると、金額の欄に入り、続けて数字を打てる', async () => {
    await open(noEntry)
    const group = () => screen.getByRole('group', { name: /借方1行目の勘定科目を選ぶ/ })
    await user.click([...group().querySelectorAll('li button')].find((b) => b.textContent!.includes(NO_ENTRY))!)
    expect(screen.getByText('金額は入れない')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /^借方1行目の勘定科目/ }))
    await user.click([...group().querySelectorAll('li button')].find((b) => !b.textContent!.includes(NO_ENTRY))!)
    await user.keyboard('800')
    expect(amounts()[0]!.value).toBe('800')
  })

  it('「×」で金額だけを消すと、その金額の欄に入り、続けて打ち直せる', async () => {
    await open(journal)
    await user.keyboard('1')
    await user.keyboard('500')
    await user.click(screen.getByRole('button', { name: '借方1行目の金額を消す' }))
    expect(amounts()[0]!.value).toBe('')
    await user.keyboard('700')
    expect(amounts()[0]!.value).toBe('700')
  })
})

describe('記録', () => {
  it('打ちかけの式のまま「わからない」を押すと、式の答えが記録に残る', async () => {
    await open(single)
    await user.keyboard('600*2')
    await user.click(screen.getByRole('button', { name: /^わからない/ }))
    await wait(100)
    expect(repo.data.attempts).toHaveLength(1)
    expect(repo.data.attempts[0]).toMatchObject({ result: 'unknown', response: { type: 'numeric', values: [{ value: 1200 }] } })
  })

  it('1問だけの出題を解き直すと、前に入れた答えは残っていない', async () => {
    await open(single)
    await user.keyboard('123{Enter}')
    await wait(1000)
    await user.keyboard('{Enter}')
    await wait(1000)
    await user.click(screen.getByRole('button', { name: /解き直す/ }))
    await wait(1000)
    expect(amounts()[0]!.value).toBe('')
  })

  it('開いたまま午前4時をまたいで戻ると、今日の分を数え直す', async () => {
    await open(single, pair, directed)
    const line = () => document.body.textContent!.match(/[^　 ]*[0-9０-９]+／[0-9０-９]+問/)?.[0]
    await user.keyboard('123')
    const values = single.type === 'numeric' ? single.answer.values : []
    await user.clear(amounts()[0]!)
    await user.keyboard(`${values[0]!.value}{Enter}`)
    await wait(1000)
    const before = line()
    expect(before).toBeTruthy()
    vi.setSystemTime(new Date('2026-12-23T08:00:00+09:00'))
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await wait(100)
    expect(line()).not.toBe(before)
  })
})
