// 記録の画面に出す「正答率」「大問別の正答率」「復習箱」（2026-12-08 ホームから移した。docs/plan.md 6章46）
import { FIELD_NAMES, allQuestions, questionById, sisterUnits } from '../data'
import { EXAM_PARTS } from '../domain/examPart'
import type { ExamPart } from '../domain/examPart'
import type { CardState } from '../domain/leitner'
import type { Attempt } from '../domain/records'
import { matchSetup } from '../domain/session'
import { unitAttempts } from '../domain/sisters'
import {
  RECENT_LIMIT,
  accuracyByField,
  accuracyByPart,
  accuracyOf,
  dueForecast,
  firstAttempts,
  rate,
  recentAttempts,
  summarizeBoxes,
} from '../domain/stats'
import type { Question } from '../domain/types'
import { percent } from '../screens/HomeScreen'

/** 全体・商業／工業の正答率（直近と初見） */
export function AccuracySection({ attempts }: { attempts: readonly Attempt[] }) {
  const recent = recentAttempts(attempts, questionById)
  const first = firstAttempts(unitAttempts(attempts, allQuestions, sisterUnits), questionById)
  const overall = { recent: accuracyOf(recent), total: accuracyOf(attempts.filter((a) => questionById.has(a.questionId))), first: accuracyOf(first) }
  const byField = { recent: accuracyByField(recent, questionById), first: accuracyByField(first, questionById) }
  return (
    <section className="rounded-xl bg-white p-4 shadow-sm">
      <h2 className="font-bold">正答率（直近{RECENT_LIMIT}回）</h2>
      <p className="mt-1 flex items-baseline gap-2">
        <b className="text-3xl">{percent(rate(overall.recent))}</b>
        <span className="text-sm text-slate-500">
          {overall.recent.attempts}回・通算 {percent(rate(overall.total))}
        </span>
      </p>
      <p className="mt-1 text-sm">
        初見 <b className="text-base">{percent(rate(overall.first))}</b>
        <span className="ml-2 text-slate-500">（はじめて解いた{overall.first.attempts}問のうち{overall.first.correct}問正解）</span>
      </p>
      <ul className="mt-3 space-y-3">
        {(['commercial', 'industrial'] as const).map((field) => {
          const a = byField.recent.get(field) ?? { attempts: 0, correct: 0 }
          const r = rate(a)
          const firstRate = rate(byField.first.get(field) ?? { attempts: 0, correct: 0 })
          return (
            <li key={field}>
              <div className="flex items-baseline justify-between text-sm">
                <span className="font-bold">{FIELD_NAMES[field]}</span>
                <span>
                  <b className="text-base">{percent(r)}</b>
                  <span className="ml-2 text-slate-500">
                    {a.attempts}回・初見 {percent(firstRate)}
                  </span>
                </span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded bg-slate-100">
                <div className={`h-full ${r !== null && r >= 0.7 ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${(r ?? 0) * 100}%` }} />
              </div>
            </li>
          )
        })}
      </ul>
      <p className="mt-2 text-xs text-slate-500">
        合格ラインは70％です。直近{RECENT_LIMIT}回の解答で出しています（同じ日に同じ問題を解き直した分は、1回目だけを数えます）。復習が多い時期は、前にまちがえた問題が多く出るので低めに出ます。「初見」は、各問題をはじめて解いたときだけの正答率です。本番は毎回はじめての問題なので、いちばん本番に近い数字です（復習でくり返した問題は、答えを覚えたぶん高めに出ます）。
      </p>
    </section>
  )
}

/** 大問別の正答率。行を押すと、その大問の練習になる問題だけを解く */
export function PartAccuracySection({
  attempts,
  pool,
  excludeRevised,
  onPart,
}: {
  attempts: readonly Attempt[]
  pool: readonly Question[]
  excludeRevised: boolean
  onPart: (part: ExamPart) => void
}) {
  const recent = recentAttempts(attempts, questionById)
  const first = firstAttempts(unitAttempts(attempts, allQuestions, sisterUnits), questionById)
  const byPart = { recent: accuracyByPart(recent, questionById), first: accuracyByPart(first, questionById) }
  const allTopicIds = [...new Set(pool.map((q) => q.topic))]
  return (
    <section className="rounded-xl bg-white p-4 shadow-sm">
      <h2 className="font-bold">大問別の正答率（直近{RECENT_LIMIT}回）</h2>
      <ul className="mt-2 space-y-1">
        {EXAM_PARTS.map((part) => {
          const a = byPart.recent.get(part.id) ?? { attempts: 0, correct: 0 }
          const r = rate(a)
          const firstRate = rate(byPart.first.get(part.id) ?? { attempts: 0, correct: 0 })
          const low = r !== null && r < 0.7
          const available = matchSetup(pool, { topics: allTopicIds, excludeRevised, parts: [part.id] }).length > 0
          return (
            <li key={part.id}>
              {/* 行を押すと、その大問の練習になる問題だけを解く（「前回選んだ範囲」は変えない） */}
              <button
                type="button"
                onClick={() => onPart(part.id)}
                disabled={!available}
                aria-label={`${part.name}の問題を解く（正答率 ${percent(r)}）`}
                className="-mx-2 block min-h-12 w-[calc(100%+1rem)] rounded-lg px-2 py-1.5 text-left hover:bg-slate-50 disabled:opacity-60"
              >
                <span className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="min-w-0">
                    <b>{part.name}</b>
                    <span className="ml-2 text-xs text-slate-500">
                      {part.summary}・{part.points}点
                    </span>
                  </span>
                  <span className="shrink-0">
                    <b>{percent(r)}</b>
                    <span className="ml-2 inline-block w-10 text-right text-xs text-slate-500">{a.attempts}回</span>
                  </span>
                </span>
                <span className="mt-1 flex items-center gap-2">
                  <span className="h-1.5 flex-1 overflow-hidden rounded bg-slate-100">
                    <span className={`block h-full ${r !== null && r >= 0.7 ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${(r ?? 0) * 100}%` }} />
                  </span>
                  <span className="w-16 shrink-0 text-right text-xs text-slate-500">初見 {percent(firstRate)}</span>
                  <span className={`w-12 shrink-0 text-right text-xs font-bold text-brand-700 ${low ? '' : 'opacity-60'}`}>{low ? '練習 ›' : '›'}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <p className="mt-2 text-xs text-slate-500">配点の大きい大問から、70％を超えるようにしていきます。行を押すと、その大問の練習になる問題だけを解けます。</p>
    </section>
  )
}

/** 復習箱（姉妹問題の組は1問と数えた units を渡す） */
export function ReviewBoxSection({ units, cards, today }: { units: readonly Question[]; cards: ReadonlyMap<string, CardState>; today: string }) {
  const boxes = summarizeBoxes(units, cards, today)
  const forecast = dueForecast(units, cards, today)
  return (
    <section className="rounded-xl bg-white p-4 shadow-sm">
      <h2 className="font-bold">復習箱</h2>
      <ul className="mt-2 grid grid-cols-7 gap-1 text-center text-xs">
        {[
          { label: '未着手', value: boxes.unseen },
          ...boxes.boxes.map((value, i) => ({ label: `箱${i + 1}`, value })),
          { label: '習得', value: boxes.mastered },
        ].map((cell) => (
          <li key={cell.label} className="rounded bg-slate-50 py-2">
            <div className="text-base font-bold tabular-nums">{cell.value}</div>
            <div className="whitespace-nowrap text-slate-500">{cell.label}</div>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm">
        これからの復習：明日 <b className="tabular-nums">{forecast.tomorrow}</b>問・7日以内 <b className="tabular-nums">{forecast.week}</b>問
      </p>
      <p className="mt-2 text-xs text-slate-500">
        初めて正解した問題は7日後に出ます。そのあと期日に正解するたびに14・30日後へ延び、30日後にも正解すると習得（今日の復習には出なくなります。受験日の2週間前からは、しばらく解いていないものだけもう一度出ます）。まちがえると翌日にもう一度出て、次に正解すると3日後に出ます。期日より前に正解しても、箱は進みません。日付は朝4時に切り替わります。
      </p>
    </section>
  )
}
