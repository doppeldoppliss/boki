import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { allQuestions, questionById, topicById, topics } from '../data'
import { studyDay } from '../domain/leitner'
import { buildExport, mergeRecords, parseExport } from '../domain/records'
import { playable, startEndless } from '../domain/session'
import { WEAK_MIN_ATTEMPTS, accuracyByTopic, coverageByTopic, rate, weakTopics } from '../domain/stats'
import { useStudyData } from '../hooks/useStudyData'
import { repo } from '../storage'
import { percent } from './HomeScreen'

export function RecordsScreen() {
  const navigate = useNavigate()
  const { data, error, reload } = useStudyData()
  const [message, setMessage] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  if (error) return <div className="rounded-xl bg-white p-4 text-slate-600 shadow-sm">記録の保存領域が使えません（{error}）。</div>
  if (!data) return <div className="p-4 text-slate-500">読み込み中…</div>

  const byTopic = accuracyByTopic(data.attempts, questionById)
  const weak = weakTopics(byTopic)
  // 論点ごとに、一度でも解いた問題の数（過去問道場の「達成度」にあたる）
  const coverage = coverageByTopic(playable(allQuestions, data.settings.includeDraft), data.cards)
  const poolTopics = topics.filter((t) => coverage.has(t.id))
  const flags = [...data.flags].sort((a, b) => b.flaggedAt.localeCompare(a.flaggedAt))

  const exportRecords = async () => {
    const records = await repo.exportRecords()
    const now = new Date()
    const blob = new Blob([JSON.stringify(buildExport(records, now), null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `boki2-records-${studyDay(now)}.json`
    link.click()
    URL.revokeObjectURL(url)
    setMessage(`記録を書き出しました（解答 ${records.attempts.length}件、疑義 ${records.flags.length}件）。`)
  }

  const importRecords = async (file: File) => {
    try {
      const parsed = parseExport(JSON.parse(await file.text()))
      if (typeof parsed === 'string') {
        setMessage(parsed)
        return
      }
      const local = await repo.exportRecords()
      const merged = mergeRecords(local, parsed)
      await repo.replaceRecords(merged)
      setMessage(`記録を読み込みました。この端末の記録と合わせて、解答 ${merged.attempts.length}件になりました。`)
      reload()
    } catch {
      setMessage('ファイルを読めませんでした。このアプリで書き出した記録ファイル（.json）を選んでください。')
    }
  }

  /** 苦手論点だけを、問数を決めずに解く（前回「範囲を選ぶ」で選んだ範囲は変えない） */
  const practice = async (topicId: string) => {
    const pool = playable(allQuestions, data.settings.includeDraft)
    const next = startEndless(pool, data.cards, { topics: [topicId], excludeRevised: data.settings.lastSetup?.excludeRevised ?? false }, new Date())
    if (!next) return
    await repo.saveSession(next)
    navigate('/play')
  }

  const toggleDraft = async (includeDraft: boolean) => {
    await repo.saveSettings({ ...data.settings, includeDraft })
    reload()
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">苦手論点</h2>
        {weak.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">
            {WEAK_MIN_ATTEMPTS}回以上解いて正答率が70％未満の論点が、ここに出ます。いまはありません。
          </p>
        ) : (
          <ul className="mt-2 space-y-2 text-sm">
            {weak.map((id) => {
              const a = byTopic.get(id)
              return (
                <li key={id} className="flex items-center gap-2">
                  <span className="flex-1">{topicById.get(id)?.name ?? id}</span>
                  <span className="font-bold text-rose-700">{a ? percent(rate(a)) : ''}</span>
                  <button type="button" onClick={() => void practice(id)} className="h-10 shrink-0 rounded-lg border border-brand-700 px-3 text-sm font-bold text-brand-700">
                    解く
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">論点ごとの正答率と進み具合</h2>
        <p className="mt-1 text-xs text-slate-500">バーの右は、その論点で一度でも解いた問題の数です。</p>
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {poolTopics.map((t) => {
            const a = byTopic.get(t.id) ?? { attempts: 0, correct: 0 }
            const r = rate(a)
            const c = coverage.get(t.id) ?? { solved: 0, total: 0 }
            return (
              <li key={t.id} className="py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span>{t.name}</span>
                  <span className="shrink-0">
                    <b>{percent(r)}</b>
                    <span className="ml-2 text-xs text-slate-500">
                      {a.correct}/{a.attempts}回
                    </span>
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded bg-slate-100">
                    <div className={`h-full ${r !== null && r >= 0.7 ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${(r ?? 0) * 100}%` }} />
                  </div>
                  <span className={`w-24 shrink-0 text-right text-xs tabular-nums ${c.solved === c.total ? 'text-emerald-700' : 'text-slate-400'}`}>
                    解いた {c.solved}/{c.total}問
                  </span>
                </div>
              </li>
            )
          })}
        </ul>
      </section>

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">疑義を付けた問題（{flags.length}）</h2>
        {flags.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">解説画面で「疑義の印を付ける」を押した問題が、ここに並びます。</p>
        ) : (
          <>
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {flags.map((flag) => {
                const q = questionById.get(flag.questionId)
                return (
                  <li key={flag.questionId} className="flex items-start gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-slate-500">
                        {flag.questionId}（{new Date(flag.flaggedAt).toLocaleDateString('ja-JP')}）
                      </p>
                      <p className="line-clamp-2">{q?.question ?? 'この問題はなくなりました'}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void repo.removeFlag(flag.questionId).then(reload)}
                      className="h-10 shrink-0 rounded-lg border border-slate-300 px-3 text-sm text-slate-600"
                    >
                      外す
                    </button>
                  </li>
                )
              })}
            </ul>
            <p className="mt-2 text-xs text-slate-500">記録を書き出して Claude に渡すと、印の付いた問題をまとめて見直せます。</p>
          </>
        )}
      </section>

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">記録の書き出し・読み込み</h2>
        <p className="mt-1 text-sm text-slate-500">
          記録はこの端末の中だけに保存されます。スマホとPCで記録を移すとき、バックアップを取るときに使います。読み込んでも、この端末の記録は消えません。
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => void exportRecords()} className="h-12 rounded-lg border border-brand-700 font-bold text-brand-700">
            書き出す
          </button>
          <button type="button" onClick={() => fileInput.current?.click()} className="h-12 rounded-lg border border-brand-700 font-bold text-brand-700">
            読み込む
          </button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void importRecords(file)
            e.target.value = ''
          }}
        />
        {message && (
          <p className="mt-3 rounded bg-slate-50 p-2 text-sm" role="status">
            {message}
          </p>
        )}
        <p className="mt-3 text-xs text-slate-500">
          解答の記録 {data.attempts.length}件 ／ 解いた問題 {data.cards.size}問
        </p>
      </section>

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">開発用</h2>
        <label className="mt-1 flex min-h-12 items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5 shrink-0 accent-brand-700"
            checked={data.settings.includeDraft}
            onChange={(e) => void toggleDraft(e.target.checked)}
          />
          <span>
            検証待ちの問題も出題する（いま {allQuestions.filter((q) => q.status === 'draft').length}問。正解が誤っている可能性があります）
          </span>
        </label>
      </section>
    </div>
  )
}
