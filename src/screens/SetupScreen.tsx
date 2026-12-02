import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { FIELD_NAMES, allQuestions, topics } from '../data'
import { studyDay } from '../domain/leitner'
import type { SessionState, SetupOptions } from '../domain/records'
import { matchSetup, pickForSetup, playable } from '../domain/session'
import type { Field } from '../domain/types'
import { useStudyData } from '../hooks/useStudyData'
import { repo } from '../storage'

const COUNTS = [10, 20, 50]
const FIELDS: Field[] = ['commercial', 'industrial']

export function SetupScreen() {
  const navigate = useNavigate()
  const { data, error } = useStudyData()
  const [options, setOptions] = useState<SetupOptions | null>(null)

  // 前回の設定を引き継ぐ。初めてなら、問題のある論点をすべて選んだ状態にする
  useEffect(() => {
    if (!data || options) return
    const pool = playable(allQuestions, data.settings.includeDraft)
    const available = new Set(pool.map((q) => q.topic))
    const last = data.settings.lastSetup
    setOptions(
      last
        ? { ...last, topics: last.topics.filter((t) => available.has(t)) }
        : { topics: [...available], count: 10, excludeRevised: false },
    )
  }, [data, options])

  if (error) return <div className="rounded-xl bg-white p-4 text-slate-600 shadow-sm">記録の保存領域が使えません（{error}）。</div>
  if (!data || !options) return <div className="p-4 text-slate-500">読み込み中…</div>

  const pool = playable(allQuestions, data.settings.includeDraft)
  const countByTopic = new Map<string, number>()
  for (const q of pool) {
    if (options.excludeRevised && q.revision2027 !== null) continue
    countByTopic.set(q.topic, (countByTopic.get(q.topic) ?? 0) + 1)
  }
  const selected = new Set(options.topics)
  const matched = matchSetup(pool, options).length

  const toggleTopic = (id: string) => {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setOptions({ ...options, topics: [...next] })
  }
  const setField = (field: Field, on: boolean) => {
    const ids = topics.filter((t) => t.field === field && (countByTopic.get(t.id) ?? 0) > 0).map((t) => t.id)
    const next = new Set(selected)
    for (const id of ids) {
      if (on) next.add(id)
      else next.delete(id)
    }
    setOptions({ ...options, topics: [...next] })
  }

  const start = async () => {
    const picked = pickForSetup(pool, data.cards, options, studyDay(new Date()))
    if (picked.length === 0) return
    const session: SessionState = {
      mode: 'custom',
      questionIds: picked.map((q) => q.id),
      index: 0,
      results: [],
      startedAt: new Date().toISOString(),
    }
    await repo.saveSettings({ ...data.settings, lastSetup: options })
    await repo.saveSession(session)
    navigate('/play')
  }

  return (
    <div className="space-y-4 pb-16">
      {FIELDS.map((field) => {
        const fieldTopics = topics.filter((t) => t.field === field)
        const selectable = fieldTopics.filter((t) => (countByTopic.get(t.id) ?? 0) > 0)
        const allOn = selectable.length > 0 && selectable.every((t) => selected.has(t.id))
        return (
          <section key={field} className="rounded-xl bg-white p-4 shadow-sm">
            <div className="mb-1 flex items-center justify-between">
              <h2 className="font-bold">{FIELD_NAMES[field]}</h2>
              {selectable.length > 0 && (
                <button type="button" onClick={() => setField(field, !allOn)} className="px-2 py-2 text-sm text-brand-700">
                  {allOn ? 'すべて外す' : 'すべて選ぶ'}
                </button>
              )}
            </div>
            <ul className="divide-y divide-slate-100">
              {fieldTopics.map((t) => {
                const count = countByTopic.get(t.id) ?? 0
                return (
                  <li key={t.id}>
                    <label className={`flex min-h-12 items-center gap-3 py-2 text-sm ${count === 0 ? 'text-slate-400' : ''}`}>
                      <input
                        type="checkbox"
                        className="h-5 w-5 shrink-0 accent-brand-700"
                        checked={count > 0 && selected.has(t.id)}
                        disabled={count === 0}
                        onChange={() => toggleTopic(t.id)}
                      />
                      <span className="flex-1">{t.name}</span>
                      <span className="shrink-0 text-xs text-slate-400">第{t.examSections.join('・')}問</span>
                      <span className="w-10 shrink-0 text-right tabular-nums">{count}問</span>
                    </label>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="mb-2 font-bold">出題数</h2>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="出題数">
          {COUNTS.map((count) => (
            <button
              key={count}
              type="button"
              role="radio"
              aria-checked={options.count === count}
              onClick={() => setOptions({ ...options, count })}
              className={`h-12 rounded-lg border ${
                options.count === count ? 'border-brand-700 bg-brand-50 font-bold text-brand-800' : 'border-slate-300 bg-white'
              }`}
            >
              {count}問
            </button>
          ))}
        </div>
        <label className="mt-4 flex min-h-12 items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5 shrink-0 accent-brand-700"
            checked={options.excludeRevised}
            onChange={(e) => setOptions({ ...options, excludeRevised: e.target.checked })}
          />
          <span>2027年改定で廃止・変更の問題を除く（2027年4月以降に受験するとき用）</span>
        </label>
      </section>

      <div className="fixed inset-x-0 bottom-[calc(2.9rem+env(safe-area-inset-bottom))] z-10 border-t border-slate-200 bg-white/95 px-4 py-2 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <p className="flex-1 text-sm text-slate-600">
            該当 <b>{matched}</b> 問
            {matched > 0 && <span className="text-slate-500">（{Math.min(matched, options.count)}問を出題）</span>}
          </p>
          <button
            type="button"
            onClick={() => void start()}
            disabled={matched === 0}
            className="h-12 rounded-lg bg-brand-700 px-8 font-bold text-white disabled:bg-slate-300"
          >
            始める
          </button>
        </div>
      </div>
    </div>
  )
}
