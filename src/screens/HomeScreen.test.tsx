// @vitest-environment jsdom
// ホームの「今日の復習」が、前回「範囲を選ぶ」で選んだ範囲だけを数えて出すことを確かめる（docs/plan.md 6章91）
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryRepo } from '../components/testing/memoryRepo'
import { allQuestions, questionById } from '../data'
import { makeCard } from '../domain/testing'
import { HomeScreen } from './HomeScreen'

const store = vi.hoisted(() => ({ repo: null as unknown }))
vi.mock('../storage', () => ({
  get repo() {
    return store.repo
  },
}))
const repo = createMemoryRepo()
store.repo = repo

// 姉妹問題の組（組は1問と数える）を外して、数を分かりやすくする
const plain = (topic: string) => allQuestions.filter((q) => q.status === 'verified' && q.topic === topic && !q.note.includes('類題')).slice(0, 3)
const commercial = plain('fixed-assets')
const industrial = plain('process')

async function open(topics: string[]) {
  repo.data.cards = [...commercial, ...industrial].map((q) => makeCard(q.id, { rev: q.meta.rev, dueDay: '2026-12-22' }))
  repo.data.settings = { ...repo.data.settings, lastSetup: { topics, excludeRevised: false } }
  render(
    <MemoryRouter>
      <HomeScreen />
    </MemoryRouter>,
  )
  await act(async () => void (await vi.advanceTimersByTimeAsync(10)))
}

beforeEach(() => {
  vi.useFakeTimers()
  // 学習日は端末の現地時間で決まるので、現地時間の昼にする（UTC でも日本時間でも同じ日）
  vi.setSystemTime(new Date(2026, 11, 22, 12, 0))
  repo.reset()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('今日の復習だけ', () => {
  it('選んだ範囲の復習だけを数えて出し、範囲の外の数を添える', async () => {
    expect([commercial.length, industrial.length]).toEqual([3, 3])
    await open(['fixed-assets'])
    expect(document.body.textContent).toContain('復習 3問')
    expect(document.body.textContent).toContain('選んだ範囲の外に、期日の来た復習が3問あります')
    fireEvent.click(screen.getByRole('button', { name: '今日の復習だけ' }))
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)))
    expect(repo.data.session?.questionIds.map((id) => questionById.get(id)?.topic)).toEqual(['fixed-assets', 'fixed-assets', 'fixed-assets'])
  })

  it('範囲に入れると、範囲の外だった復習も出る', async () => {
    await open(['fixed-assets', 'process'])
    expect(document.body.textContent).toContain('復習 6問')
    expect(document.body.textContent).not.toContain('選んだ範囲の外')
  })
})
