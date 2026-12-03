import { Link, useNavigate } from 'react-router'
import { FIELD_NAMES, allQuestions, questionById, topics } from '../data'
import { daysBetween, studyDay } from '../domain/leitner'
import type { SessionState } from '../domain/records'
import { pickForReview, playable } from '../domain/session'
import { accuracyByField, rate, summarizeBoxes } from '../domain/stats'
import { useStudyData } from '../hooks/useStudyData'
import { repo } from '../storage'

/** 目標にする試験日（第175回 統一試験） */
const EXAM_DAY = '2027-02-28'

export function percent(value: number | null): string {
  return value === null ? '—' : `${Math.round(value * 100)}％`
}

export function HomeScreen() {
  const navigate = useNavigate()
  const { data, error } = useStudyData()

  if (error) {
    return (
      <div className="rounded-xl bg-white p-4 text-slate-600 shadow-sm">
        記録の保存領域が使えません（{error}）。プライベートブラウズを解除するか、ブラウザの設定を確認してください。
      </div>
    )
  }
  if (!data) return <div className="p-4 text-slate-500">読み込み中…</div>

  const today = studyDay(new Date())
  const pool = playable(allQuestions, data.settings.includeDraft)
  const boxes = summarizeBoxes(pool, data.cards, today)
  const byField = accuracyByField(data.attempts, questionById)
  const session = data.session && data.session.index < data.session.questionIds.length ? data.session : null
  const daysLeft = daysBetween(today, EXAM_DAY)
  const draft = allQuestions.filter((q) => q.status === 'draft').length
  const verified = allQuestions.filter((q) => q.status === 'verified').length

  const startReview = async () => {
    const picked = pickForReview(pool, data.cards, today)
    if (picked.length === 0) return
    const next: SessionState = {
      mode: 'review',
      questionIds: picked.map((q) => q.id),
      index: 0,
      results: [],
      startedAt: new Date().toISOString(),
    }
    await repo.saveSession(next)
    navigate('/play')
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="text-sm text-slate-500">今日の復習</h2>
        <p className="mt-1 text-3xl font-bold">
          {boxes.due}
          <span className="ml-1 text-base font-normal">問</span>
        </p>
        <div className="mt-4 space-y-2">
          {session && (
            <Link to="/play" className="block rounded-lg bg-brand-700 py-3 text-center font-bold text-white">
              {session.setup ? `続きから（${session.index + 1}問目）` : `続きから（${session.index + 1} / ${session.questionIds.length} 問目）`}
            </Link>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void startReview()}
              disabled={boxes.due === 0}
              className={`rounded-lg py-3 text-center font-bold ${
                session ? 'border border-brand-700 text-brand-700' : 'bg-brand-700 text-white'
              } disabled:border-0 disabled:bg-slate-200 disabled:text-slate-400`}
            >
              今日の復習
            </button>
            <Link to="/setup" className="rounded-lg border border-brand-700 py-3 text-center font-bold text-brand-700">
              問題を選ぶ
            </Link>
          </div>
        </div>
        {boxes.due === 0 && <p className="mt-3 text-sm text-slate-500">今日の復習はありません。「問題を選ぶ」から新しい問題を解きましょう。</p>}
      </section>

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="text-sm text-slate-500">試験まで</h2>
        <p className="mt-1">
          {daysLeft >= 0 ? (
            <>
              あと <b className="text-2xl">{daysLeft}</b> 日
            </>
          ) : (
            '試験日を過ぎました'
          )}
          <span className="ml-2 text-sm text-slate-500">（2027年2月28日 第175回 統一試験）</span>
        </p>
      </section>

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="text-sm text-slate-500">分野別の正答率</h2>
        <ul className="mt-2 space-y-3">
          {(['commercial', 'industrial'] as const).map((field) => {
            const a = byField.get(field) ?? { attempts: 0, correct: 0 }
            const r = rate(a)
            return (
              <li key={field}>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-bold">{FIELD_NAMES[field]}</span>
                  <span>
                    <b className="text-base">{percent(r)}</b>
                    <span className="ml-2 text-slate-500">{a.attempts}回</span>
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded bg-slate-100">
                  <div className={`h-full ${r !== null && r >= 0.7 ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${(r ?? 0) * 100}%` }} />
                </div>
              </li>
            )
          })}
        </ul>
        <p className="mt-2 text-xs text-slate-500">合格ラインは70％です。</p>
      </section>

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="text-sm text-slate-500">復習箱</h2>
        <ul className="mt-2 grid grid-cols-7 gap-1 text-center text-xs">
          {[
            { label: '未着手', value: boxes.unseen },
            ...boxes.boxes.map((value, i) => ({ label: `箱${i + 1}`, value })),
            { label: '習得', value: boxes.mastered },
          ].map((cell) => (
            <li key={cell.label} className="rounded bg-slate-50 py-2">
              <div className="text-base font-bold tabular-nums">{cell.value}</div>
              <div className="text-slate-500">{cell.label}</div>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-slate-500">正解すると次の箱へ進み、復習の間隔が 1・3・7・14・30日 と延びます。間違えると箱1に戻ります。</p>
      </section>

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="text-sm text-slate-500">収録問題</h2>
        <p className="mt-1">
          出題可能 <b>{verified}</b> 問 ／ 検証待ち <b>{draft}</b> 問 ／ 論点 {topics.length}
        </p>
      </section>
    </div>
  )
}
