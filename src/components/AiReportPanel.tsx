// 記録の画面の「AI に読ませる記録」（docs/plan.md 6章88）。問題文・正解・本人の答え・解説を1つの文章にまとめて、
// コピーするかファイルに書き出す。まとめる中身は domain/aiReport.ts
import { useState } from 'react'
import { allMocks, allQuestions, allSets, sisterUnits, topics } from '../data'
import { AI_REPORT_PERIODS, buildAiReport } from '../domain/aiReport'
import type { Question } from '../domain/types'
import type { StudyData } from '../hooks/useStudyData'

export function AiReportPanel({ data, pool, today }: { data: StudyData; pool: readonly Question[]; today: string }) {
  const [days, setDays] = useState<number | null>(7)
  const [message, setMessage] = useState<string | null>(null)

  // 押したその場で作る（コピーは、押した操作の中でしか許されない端末があるので、待ち時間をはさまない）
  const build = () =>
    buildAiReport(
      {
        attempts: data.attempts,
        cards: data.cards,
        flags: data.flags,
        examAttempts: data.examAttempts,
        questions: allQuestions,
        pool,
        topics,
        sets: allSets,
        mocks: allMocks,
        units: sisterUnits,
      },
      { today, days },
    )
  const summary = (report: ReturnType<typeof build>) =>
    `約${Math.round(report.text.length / 100) * 100}字、くわしく書いた問題 ${report.details}問${report.omitted > 0 ? `（長くなるので、ほかの${report.omitted}問は、はぶきました。期間を短くすると入ります）` : ''}`

  const copy = () => {
    const report = build()
    if (!navigator.clipboard) {
      setMessage('この端末ではコピーできません。「ファイルに書き出す」を使ってください。')
      return
    }
    navigator.clipboard.writeText(report.text).then(
      () => setMessage(`コピーしました（${summary(report)}）。AI との会話に貼り付けてください。`),
      () => setMessage('コピーできませんでした。「ファイルに書き出す」を使ってください。'),
    )
  }

  const download = () => {
    const report = build()
    const url = URL.createObjectURL(new Blob([report.text], { type: 'text/markdown' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `boki2-ai-${today}.md`
    link.click()
    // すぐ取り消すと、iPhone で保存する前にファイルが消えることがある（docs/plan.md 6章90）
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    setMessage(`書き出しました（${summary(report)}）。ファイルを AI に渡してください。`)
  }

  return (
    <section className="rounded-xl bg-white p-4 shadow-sm">
      <h2 className="font-bold">AI に読ませる記録</h2>
      <p className="mt-1 text-sm text-slate-500">
        成績のまとめと、まちがえた問題（問題文・正解・自分の答え・解説）を1つの文章にします。Claude などに渡すと、まちがいの傾向や次に練習する所を聞けます。
      </p>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="まちがえた問題をくわしく書く期間">
        {AI_REPORT_PERIODS.map((p) => {
          const selected = p.days === days
          return (
            <button
              key={p.label}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                setDays(p.days)
                setMessage(null)
              }}
              className={`h-9 rounded-full border px-3 text-sm ${selected ? 'border-brand-700 bg-brand-700 font-bold text-white' : 'border-slate-300 bg-white text-slate-700'}`}
            >
              {p.label}
            </button>
          )
        })}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={copy} className="h-12 rounded-lg border border-brand-700 font-bold text-brand-700">
          コピーする
        </button>
        <button type="button" onClick={download} className="h-12 rounded-lg border border-brand-700 font-bold text-brand-700">
          ファイルに書き出す
        </button>
      </div>
      {message && (
        <p className="mt-3 rounded bg-slate-50 p-2 text-sm" role="status">
          {message}
        </p>
      )}
      <p className="mt-3 text-xs text-slate-500">
        成績の数字は全期間の分、まちがえた問題は選んだ期間の分です（くり返しまちがえている問題は、期間の外でも入ります）。大問まるごと・模試は、点と時間、落とした欄の論点だけが入ります。
      </p>
    </section>
  )
}
