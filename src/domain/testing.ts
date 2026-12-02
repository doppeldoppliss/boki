// テスト用の問題・記録を作る道具（本体のコードからは使わない）
import type { CardState } from './leitner'
import type { Attempt, AttemptResult } from './records'
import type { ChoiceQuestion } from './types'

export function makeQuestion(id: string, overrides: Partial<ChoiceQuestion> = {}): ChoiceQuestion {
  return {
    id,
    type: 'choice',
    field: 'commercial',
    topic: 'fixed-assets',
    examSection: [1],
    revision2027: null,
    status: 'verified',
    difficulty: 1,
    question: '問題文',
    choices: ['あ', 'い'],
    answer: { choice: 'あ' },
    explanation: '解説',
    note: 'メモ',
    meta: { createdAt: '2026-12-02', updatedAt: '2026-12-02', rev: 1, author: 'claude' },
    ...overrides,
  }
}

export function makeCard(questionId: string, overrides: Partial<CardState> = {}): CardState {
  return {
    questionId,
    rev: 1,
    box: 1,
    dueDay: '2026-12-10',
    mastered: false,
    lastAnsweredAt: '2026-12-09T03:00:00.000Z',
    ...overrides,
  }
}

let counter = 0

export function makeAttempt(
  questionId: string,
  result: AttemptResult,
  overrides: Partial<Attempt> = {},
): Attempt {
  counter++
  return {
    uid: `uid-${counter}`,
    questionId,
    rev: 1,
    answeredAt: `2026-12-09T03:00:${String(counter % 60).padStart(2, '0')}.000Z`,
    day: '2026-12-09',
    result,
    ...overrides,
  }
}

/** 毎回同じ並びになる乱数（テストで結果を固定する） */
export function seededRandom(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296
  }
}
