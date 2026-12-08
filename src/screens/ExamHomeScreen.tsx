// 模試と大問まるごとの一覧（docs/plan.md 6章28）
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { allMocks, allSets, mockById, setById } from '../data'
import { EXAM_PARTS } from '../domain/examPart'
import { availableMocks, drillSets, drillsOfPart, lastFinished, takenMockSetIds, unfinishedAttempt } from '../domain/examFlow'
import { VERDICT_LABEL, partName, scoreMock, scoreSet, verdictOf } from '../domain/examScore'
import type { ExamAttempt, StudySettings } from '../domain/records'
import type { ExamSet } from '../domain/types'
import { repo } from '../storage'
import { loadUiPref, saveUiPref } from '../storage/uiPrefs'

/** 「2027-02-07T…」を「2月7日」に */
function monthDay(iso: string): string {
  const d = new Date(iso)
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

/** 記録の点（制限時間になったときの答えがあれば、そちらで出す） */
export function attemptPoints(a: ExamAttempt): { points: number; maxPoints: number } | null {
  const responses = a.atLimit ?? a.responses
  if (a.kind === 'mock') {
    const mock = mockById.get(a.targetId)
    const sets = mock?.sets.map((id) => setById.get(id))
    if (!sets || sets.some((s) => s === undefined)) return null
    const score = scoreMock(sets as ExamSet[], responses)
    return { points: score.points, maxPoints: score.maxPoints }
  }
  const set = setById.get(a.targetId)
  if (!set) return null
  const score = scoreSet(set, responses)
  return { points: score.points, maxPoints: score.maxPoints }
}

function playUrl(kind: ExamAttempt['kind'], id: string): string {
  return `/exam/play?kind=${kind}&id=${encodeURIComponent(id)}`
}

export function ExamHomeScreen() {
  const [attempts, setAttempts] = useState<ExamAttempt[] | null>(null)
  const [settings, setSettings] = useState<StudySettings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [part, setPart] = useState(() => loadUiPref('drillPart'))

  useEffect(() => {
    Promise.all([repo.getExamAttempts(), repo.getSettings()])
      .then(([a, s]) => {
        setAttempts(a)
        setSettings(s)
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [])

  if (error) return <div className="rounded-xl bg-white p-4 text-slate-600 shadow-sm">記録の保存領域が使えません（{error}）。</div>
  if (!attempts || !settings) return <div className="p-4 text-slate-500">読み込み中…</div>

  const mocks = availableMocks(allMocks, setById, settings.includeDraft)
  const drills = drillSets(allSets, takenMockSetIds(attempts, mockById), settings.includeDraft)
  // 前に選んだ大問のセットがなくなっていたら、すべてを出す
  const shownPart = part === 'all' || drills.some((s) => s.part === part) ? part : 'all'
  const shownDrills = drillsOfPart(drills, shownPart, attempts)
  const finished = attempts
    .filter((a) => a.finishedAt !== undefined)
    .sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))
    .slice(0, 10)

  return (
    <div className="space-y-4">
      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">大問まるごと</h2>
        <p className="mt-1 text-sm leading-relaxed text-slate-600">
          本試験の大問1つ分を、資料を読んで答案の欄を埋める形で解きます。時間を計り、点を出します。
        </p>
        {/* 大問でしぼる（34セットが1列に並ぶと長いため。docs/plan.md 6章47）。解いている途中のセットは先に出す */}
        <div role="group" aria-label="大問でしぼる" className="-mx-1 mt-3 flex flex-wrap gap-1.5">
          {(['all', ...EXAM_PARTS.map((p) => p.id)] as const).map((id) => {
            const count = id === 'all' ? drills.length : drills.filter((s) => s.part === id).length
            if (id !== 'all' && count === 0) return null
            const selected = shownPart === id
            return (
              <button
                key={id}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  setPart(id)
                  saveUiPref('drillPart', id)
                }}
                className={`h-9 rounded-full border px-3 text-sm ${selected ? 'border-brand-700 bg-brand-700 font-bold text-white' : 'border-slate-300 bg-white text-slate-700'}`}
              >
                {id === 'all' ? 'すべて' : partName(id)}
                <span className={`ml-1 text-xs ${selected ? 'text-white/80' : 'text-slate-500'}`}>{count}</span>
              </button>
            )
          })}
        </div>
        {shownDrills.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">まだありません。</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {shownDrills.map((s) => {
              const last = lastFinished(attempts, 'drill', s.id)
              const lastScore = last ? attemptPoints(last) : null
              const open = unfinishedAttempt(attempts, 'drill', s.id)
              return (
                <li key={s.id} className="flex items-center gap-3 rounded-lg border border-slate-200 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-slate-500">
                      {partName(s.part)}
                      {s.status === 'draft' && <span className="ml-2 rounded bg-rose-100 px-1.5 font-bold text-rose-800">検証待ち</span>}
                      {s.revision2027 && <span className="ml-2 rounded bg-amber-100 px-1.5 text-amber-800">2027改定</span>}
                    </p>
                    <p className="font-bold leading-snug">{s.title}</p>
                    <p className="text-sm text-slate-600">
                      {lastScore && last?.finishedAt
                        ? `前回 ${lastScore.points}／${lastScore.maxPoints}点（${monthDay(last.finishedAt)}）`
                        : open
                          ? '解いている途中'
                          : 'まだ解いていません'}
                    </p>
                  </div>
                  <Link
                    to={playUrl('drill', s.id)}
                    className="shrink-0 rounded-lg border border-brand-700 px-4 py-2.5 text-sm font-bold text-brand-700"
                  >
                    {open ? '続きから' : '解く'}
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">模試（本試験と同じ90分・100点）</h2>
        <p className="mt-1 text-sm leading-relaxed text-slate-600">
          第1問〜第5問を通しで解きます（ふだんの練習は上の大問まるごとで。模試は2月からの仕上げに）。合否の目安は、はじめて解いた1回目の点で出します（70点で合格、75点以上なら余裕あり）。
        </p>
        {mocks.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">模試はまだありません。2月から順に追加します。</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {mocks.map((m) => {
              const first = attempts.find((a) => a.kind === 'mock' && a.targetId === m.id && a.attemptNo === 1 && a.finishedAt)
              const firstScore = first ? attemptPoints(first) : null
              const open = unfinishedAttempt(attempts, 'mock', m.id)
              return (
                <li key={m.id} className="flex items-center gap-3 rounded-lg border border-slate-200 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{m.title}</p>
                    <p className="text-sm text-slate-600">
                      {firstScore
                        ? `1回目 ${firstScore.points}点（${VERDICT_LABEL[verdictOf(firstScore.points)]}）`
                        : open
                          ? '解いている途中'
                          : 'まだ解いていません'}
                    </p>
                  </div>
                  <Link
                    to={playUrl('mock', m.id)}
                    className="shrink-0 rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-bold text-white"
                  >
                    {open ? '続きから' : first ? '解き直す' : '受ける'}
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {finished.length > 0 && (
        <section className="rounded-xl bg-white p-4 shadow-sm">
          <h2 className="font-bold">これまでの結果</h2>
          <ul className="mt-2 divide-y divide-slate-100">
            {finished.map((a) => {
              const score = attemptPoints(a)
              const title = a.kind === 'mock' ? (mockById.get(a.targetId)?.title ?? a.targetId) : (setById.get(a.targetId)?.title ?? a.targetId)
              return (
                <li key={a.uid}>
                  <Link to={`/exam/play?uid=${encodeURIComponent(a.uid)}`} className="flex items-center gap-3 py-2.5">
                    <span className="w-14 shrink-0 text-sm text-slate-500">{a.finishedAt ? monthDay(a.finishedAt) : ''}</span>
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {title}
                      {a.attemptNo > 1 && <span className="ml-1 text-slate-500">（{a.attemptNo}回目）</span>}
                    </span>
                    <span className="shrink-0 text-sm font-bold tabular-nums">{score ? `${score.points}点` : '—'}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
