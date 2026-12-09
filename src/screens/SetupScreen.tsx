import { useEffect, useState } from 'react'
import { solvedUnitKeys } from '../domain/pace'
import { useNavigate } from 'react-router'
import { FIELD_NAMES, allQuestions, sisterUnits, topics } from '../data'
import { EXAM_PARTS, examPartsOf, matchesParts, normalizeParts } from '../domain/examPart'
import type { ExamPart } from '../domain/examPart'
import type { SetupOptions } from '../domain/records'
import { initialSetup, matchSetup, playable, startEndless } from '../domain/session'
import { masteryByTopic } from '../domain/stats'
import type { Field, Question } from '../domain/types'
import { MasteryBar, MasteryLegend } from '../components/MasteryBar'
import { useStudyData } from '../hooks/useStudyData'
import { unitPool } from '../domain/sisters'
import { repo } from '../storage'

const FIELDS: Field[] = ['commercial', 'industrial']

/** 「すべて選ぶ」「すべて外す」の2つのボタン。もうその状態なら押せなくする */
function SelectAllButtons({ allOn, noneOn, onChange, label }: { allOn: boolean; noneOn: boolean; onChange: (on: boolean) => void; label: string }) {
  const style = 'h-10 rounded-lg border border-slate-300 px-3 text-sm font-bold text-brand-700 disabled:border-slate-200 disabled:text-slate-300'
  return (
    <div className="flex shrink-0 gap-2">
      <button type="button" onClick={() => onChange(true)} disabled={allOn} aria-label={`${label}をすべて選ぶ`} className={style}>
        すべて選ぶ
      </button>
      <button type="button" onClick={() => onChange(false)} disabled={noneOn} aria-label={`${label}をすべて外す`} className={style}>
        すべて外す
      </button>
    </div>
  )
}

export function SetupScreen() {
  const navigate = useNavigate()
  const { data, error } = useStudyData()
  const [options, setOptions] = useState<SetupOptions | null>(null)

  // 前回の設定を引き継ぐ。初めてなら、問題のある論点をすべて選んだ状態にする
  useEffect(() => {
    if (!data || options) return
    setOptions(initialSetup(playable(allQuestions, data.settings.includeDraft), data.settings.lastSetup))
  }, [data, options])

  if (error) return <div className="rounded-xl bg-white p-4 text-slate-600 shadow-sm">記録の保存領域が使えません（{error}）。</div>
  if (!data || !options) return <div className="p-4 text-slate-500">読み込み中…</div>

  const pool = playable(allQuestions, data.settings.includeDraft)
  const parts = normalizeParts(options.parts)
  // 論点ごとの問数は、選んだ大問に当てはまる問題だけを数える。大問ごとの問数は、論点の選択に関係なく数える
  const countByTopic = new Map<string, number>()
  // 論点ごとに、一度でも解いた問題の数（過去問道場の「網羅度」のように、どこまで進んだかを見て選べるように）
  const solvedByTopic = new Map<string, number>()
  const countByPart = new Map<ExamPart, number>()
  const inParts: Question[] = []
  // 姉妹問題の組は1問と数える（docs/plan.md 6章41）
  for (const q of unitPool(pool, sisterUnits)) {
    if (options.excludeRevised && q.revision2027 !== null) continue
    for (const part of examPartsOf(q)) countByPart.set(part, (countByPart.get(part) ?? 0) + 1)
    if (!matchesParts(q, parts)) continue
    inParts.push(q)
    countByTopic.set(q.topic, (countByTopic.get(q.topic) ?? 0) + 1)
    if (data.cards.has(q.id)) solvedByTopic.set(q.topic, (solvedByTopic.get(q.topic) ?? 0) + 1)
  }
  // 論点ごとの定着度（過去問道場のトロフィーにあたる。どこが不安定かを見て選べるように）
  const mastery = masteryByTopic(inParts, data.cards)
  const anySolved = solvedByTopic.size > 0
  const selected = new Set(options.topics)
  const matched = unitPool(matchSetup(pool, options), sisterUnits).length

  const setParts = (next: ExamPart[]) => {
    const { parts: _removed, ...rest } = options
    setOptions(next.length > 0 ? { ...rest, parts: normalizeParts(next) } : rest)
  }
  const togglePart = (id: ExamPart) => {
    setParts(parts.includes(id) ? parts.filter((p) => p !== id) : [...parts, id])
  }
  const toggleTopic = (id: string) => {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setOptions({ ...options, topics: [...next] })
  }
  /** 問題のある論点（field を渡せば、その分野の中だけ） */
  const selectableTopics = (field?: Field) =>
    topics.filter((t) => (field === undefined || t.field === field) && (countByTopic.get(t.id) ?? 0) > 0).map((t) => t.id)
  const setField = (field: Field | undefined, on: boolean) => {
    const ids = selectableTopics(field)
    const next = new Set(selected)
    for (const id of ids) {
      if (on) next.add(id)
      else next.delete(id)
    }
    setOptions({ ...options, topics: [...next] })
  }

  const partsWithQuestions = EXAM_PARTS.filter((p) => (countByPart.get(p.id) ?? 0) > 0).map((p) => p.id)
  const allTopicIds = selectableTopics()

  const start = async () => {
    const session = startEndless(pool, data.cards, options, new Date(), Math.random, sisterUnits, solvedUnitKeys(data.attempts, sisterUnits))
    if (!session) return
    await repo.saveSettings({ ...data.settings, lastSetup: options })
    await repo.saveSession(session)
    navigate('/play')
  }

  return (
    <div className="space-y-4 pb-16">
      <p className="px-1 text-sm leading-relaxed text-slate-600">
        講義で習った論点だけを選ぶと、そこから出します（「すべて外す」のあとに選ぶと早いです）。
      </p>

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <div className="mb-1 flex items-center justify-between gap-2">
          <h2 className="font-bold">大問でしぼる</h2>
          <SelectAllButtons
            label="大問"
            allOn={partsWithQuestions.every((id) => parts.includes(id))}
            noneOn={parts.length === 0}
            onChange={(on) => setParts(on ? partsWithQuestions : [])}
          />
        </div>
        <p className="mb-2 text-xs text-slate-500">
          {parts.length === 0 ? '選ばなければ、下で選んだ論点の全問が出ます。' : '選んだ大問の練習になる問題だけが出ます（複数選べます）。'}
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {EXAM_PARTS.map((p) => {
            const on = parts.includes(p.id)
            const count = countByPart.get(p.id) ?? 0
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={on}
                disabled={count === 0}
                onClick={() => togglePart(p.id)}
                className={`min-h-14 rounded-lg border px-3 py-2 text-left disabled:text-slate-300 ${
                  on ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white'
                }`}
              >
                <span className="flex items-baseline justify-between gap-1">
                  <span className="font-bold">{p.name}</span>
                  <span className="text-xs tabular-nums">{count}問</span>
                </span>
                <span className={`block text-xs ${on ? 'text-white/90' : 'text-slate-500'}`}>
                  {p.summary}・<span className="whitespace-nowrap">{p.points}点</span>
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="font-bold">論点</h2>
        <SelectAllButtons
          label="すべての論点"
          allOn={allTopicIds.every((id) => selected.has(id))}
          noneOn={allTopicIds.every((id) => !selected.has(id))}
          onChange={(on) => setField(undefined, on)}
        />
      </div>
      {anySolved && (
        <div className="-mt-2 px-1">
          <MasteryLegend />
        </div>
      )}

      {FIELDS.map((field) => {
        const fieldTopics = topics.filter((t) => t.field === field)
        const selectable = fieldTopics.filter((t) => (countByTopic.get(t.id) ?? 0) > 0)
        const allOn = selectable.every((t) => selected.has(t.id))
        const noneOn = selectable.every((t) => !selected.has(t.id))
        return (
          <section key={field} className="rounded-xl bg-white p-4 shadow-sm">
            <div className="mb-1 flex items-center justify-between gap-2">
              <h2 className="font-bold">{FIELD_NAMES[field]}</h2>
              {selectable.length > 0 && (
                <SelectAllButtons label={FIELD_NAMES[field]} allOn={allOn} noneOn={noneOn} onChange={(on) => setField(field, on)} />
              )}
            </div>
            <ul className="divide-y divide-slate-100">
              {fieldTopics.map((t) => {
                const count = countByTopic.get(t.id) ?? 0
                const solved = solvedByTopic.get(t.id) ?? 0
                return (
                  <li key={t.id}>
                    <label className={`flex min-h-12 items-center gap-3 py-2 text-sm ${count === 0 ? 'text-slate-500' : ''}`}>
                      <input
                        type="checkbox"
                        className="h-5 w-5 shrink-0 accent-brand-700"
                        checked={count > 0 && selected.has(t.id)}
                        disabled={count === 0}
                        onChange={() => toggleTopic(t.id)}
                      />
                      {/* 本試験の大問は名前の下に出す（スマホで論点名が3行に折れないように） */}
                      <span className="min-w-0 flex-1">
                        {t.name}
                        <span className="block text-xs text-slate-500">
                          本試験 第{t.examSections.join('・')}問
                          {count > 0 && solved > 0 && (
                            <span className={solved === count ? 'text-emerald-700' : ''}>
                              ・{solved === count ? '全問解いた' : `解いた ${solved}問`}
                            </span>
                          )}
                        </span>
                        {count > 0 && solved > 0 && mastery.has(t.id) && <MasteryBar mastery={mastery.get(t.id)!} className="mt-1" />}
                      </span>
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
        <h2 className="mb-2 font-bold">出題のしかた</h2>
        <p className="text-sm leading-relaxed text-slate-600">
          問数は決めません。選んだ範囲からランダムに1問ずつ出し続けます（やめたいときは、上の題名でホームへ）。{options.order === 'topic' && 'まだ解いていない問題を、上の論点から順に先に出します。'}今日すでに解いた問題はあとに回し、全問を一巡したら2周目に入ります。復習の期日が来た問題をまとめて解くときは、ホームの「今日の復習だけ」を使います。
        </p>
        <label className="mt-2 flex min-h-12 items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5 shrink-0 accent-brand-700"
            checked={options.order === 'topic'}
            onChange={(e) => {
              const { order: _removed, ...rest } = options
              setOptions(e.target.checked ? { ...rest, order: 'topic' } : rest)
            }}
          />
          <span>
            新しい問題を論点の順に出す
            <span className="block text-xs text-slate-500">基礎から順に進めたいとき用。付けないと、範囲の中からランダムに出ます。</span>
          </span>
        </label>
        {/* 2027年3月に受けるなら使わない設定なので、たたんでおく（付けたままなら開いて見せる） */}
        <details className="mt-2 rounded-lg bg-slate-50 px-3" open={options.excludeRevised}>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm text-slate-600">くわしい設定</summary>
          <label className="flex min-h-12 items-center gap-3 pb-2 text-sm">
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-brand-700"
              checked={options.excludeRevised}
              onChange={(e) => setOptions({ ...options, excludeRevised: e.target.checked })}
            />
            <span>
              2027年改定で廃止・変更の問題を除く
              <span className="block text-xs text-slate-500">2027年4月以降に受けるとき用。3月に受けるなら付けないでください（紙の手形などの問題も3月の試験に出ます）。</span>
            </span>
          </label>
        </details>
      </section>

      <div className="fixed inset-x-0 bottom-[calc(2.9rem+env(safe-area-inset-bottom))] z-10 border-t border-slate-200 bg-white/95 px-4 py-2 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <p className="flex-1 text-sm text-slate-600">
            {allTopicIds.every((id) => !selected.has(id)) ? '論点を選んでください' : <>該当 <b>{matched}</b> 問</>}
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
