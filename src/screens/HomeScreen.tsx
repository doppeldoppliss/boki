import { Link, useNavigate } from 'react-router'
import { FIELD_NAMES, allQuestions, questionById, topics } from '../data'
import { EXAM_PARTS, normalizeParts, partNames } from '../domain/examPart'
import { daysBetween, studyDay } from '../domain/leitner'
import { EXAM_DAY, GOAL_DAY, LAP_DAY, dailyPace } from '../domain/pace'
import type { SessionState } from '../domain/records'
import { REVIEW_LIMIT, initialSetup, matchSetup, pickForReview, playable, startEndless } from '../domain/session'
import { RECENT_LIMIT, accuracyByField, accuracyByPart, accuracyOf, rate, recentAttempts, summarizeBoxes } from '../domain/stats'
import { useStudyData } from '../hooks/useStudyData'
import { repo } from '../storage'

/** 「2027-02-14」を「2月14日」に */
function monthDay(day: string): string {
  return `${Number(day.slice(5, 7))}月${Number(day.slice(8, 10))}日`
}

/** 切り捨てで出す（69.6％を「70％」と出すと、70％未満の色と食い違うため） */
export function percent(value: number | null): string {
  return value === null ? '—' : `${Math.floor(value * 100)}％`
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
  // 正答率は直近の解答で出し、通算は小さく添える（はじめのころのまちがいが、いつまでも残らないように）
  const recent = recentAttempts(data.attempts, questionById)
  const overall = { recent: accuracyOf(recent), total: accuracyOf(data.attempts.filter((a) => questionById.has(a.questionId))) }
  const byField = { recent: accuracyByField(recent, questionById), total: accuracyByField(data.attempts, questionById) }
  const byPart = { recent: accuracyByPart(recent, questionById), total: accuracyByPart(data.attempts, questionById) }
  // 「すぐ始める」の範囲：前回「範囲を選ぶ」で選んだ範囲。初めてならすべての論点
  const setup = initialSetup(pool, data.settings.lastSetup)
  const matchedQuestions = matchSetup(pool, setup)
  const matched = matchedQuestions.length
  // 大問でしぼったときに1問もなくなる論点は、選んだ数に入れない
  const matchedTopics = new Set(matchedQuestions.map((q) => q.topic)).size
  // 「すぐ始める」は範囲の中の問題しか出さないので、範囲の外にある期日の問題は「今日の復習だけ」で出す
  const dueOutside = boxes.due - summarizeBoxes(matchedQuestions, data.cards, today).due
  const allTopics = setup.topics.length === new Set(pool.map((q) => q.topic)).size
  const setupParts = normalizeParts(setup.parts)
  const daysLeft = daysBetween(today, GOAL_DAY)
  const pace = dailyPace(pool, data.cards, data.attempts, today)
  // 一度でも解いた問題の割合（全問を一巡できているか）
  const solved = pool.length - boxes.unseen
  const solvedRate = pool.length === 0 ? null : solved / pool.length
  const draft = allQuestions.filter((q) => q.status === 'draft').length
  const verified = allQuestions.filter((q) => q.status === 'verified').length

  /** 範囲を選び直さずに、問数を決めない出題をすぐ始める */
  const startNow = async () => {
    const next = startEndless(pool, data.cards, setup, new Date())
    if (!next) return
    await repo.saveSession(next)
    navigate('/play')
  }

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
          {boxes.due > REVIEW_LIMIT && <span className="ml-2 text-sm font-normal text-slate-500">（「今日の復習だけ」は1回{REVIEW_LIMIT}問まで）</span>}
        </p>
        <div className="mt-4 space-y-2">
          <button
            type="button"
            onClick={() => void startNow()}
            disabled={matched === 0}
            className="block w-full rounded-lg bg-brand-700 py-4 text-center text-lg font-bold text-white disabled:bg-slate-200 disabled:text-slate-400"
          >
            すぐ始める
          </button>
          <p className="text-sm text-slate-500">
            範囲：{allTopics ? 'すべての論点' : `前回選んだ${matchedTopics}論点`}{setupParts.length > 0 && `の${partNames(setupParts)}向け`}（{matched}問{setup.excludeRevised && '・2027年改定の問題を除く'}）。{'復習の期日が来た問題から先に出ます。'}
            {dueOutside > 0 && `この範囲の外にも、期日の来た問題が${dueOutside}問あります（「今日の復習だけ」で出ます）。`}
          </p>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => void startReview()}
              disabled={boxes.due === 0}
              className="rounded-lg border border-brand-700 py-3 text-center font-bold text-brand-700 disabled:border-0 disabled:bg-slate-200 disabled:text-slate-400"
            >
              今日の復習だけ
            </button>
            <Link to="/setup" className="rounded-lg border border-brand-700 py-3 text-center font-bold text-brand-700">
              範囲を選ぶ
            </Link>
          </div>
        </div>
      </section>

      <Link to="/exam" className="flex items-center gap-3 rounded-xl bg-white p-4 shadow-sm">
        <span className="min-w-0 flex-1">
          <span className="block font-bold">大問まるごと・模試</span>
          <span className="block text-sm text-slate-500">本試験と同じ形で、大問1つ分や90分の通しを解いて点を出す</span>
        </span>
        <span className="shrink-0 text-brand-700" aria-hidden="true">›</span>
      </Link>

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="text-sm text-slate-500">目標：2027年3月中に合格</h2>
        <p className="mt-1">
          {daysLeft === 0 ? (
            <b>今日が3月の最終日です</b>
          ) : daysLeft > 0 ? (
            <>
              あと <b className="text-2xl">{daysLeft}</b> 日
            </>
          ) : (
            '目標の期限を過ぎました'
          )}
          <span className="ml-2 text-sm text-slate-500">（3月31日まで）</span>
        </p>
        <p className="mt-1 text-xs text-slate-500">ネット試験は3月4日〜31日。1回目は3月中旬までに受けると、受け直しができます。</p>
        {pace && (
          <div className="mt-3 rounded-lg bg-slate-50 p-3">
            <h3 className="text-sm font-bold">今日の目安</h3>
            <dl className="mt-1 grid grid-cols-2 gap-2">
              <div>
                <dt className="text-xs text-slate-500">新しく解く問題</dt>
                <dd>
                  {pace.newTarget === 0 ? (
                    <b>全問解き終えました</b>
                  ) : (
                    <>
                      <b className={`text-2xl ${pace.newDone >= pace.newTarget ? 'text-emerald-600' : ''}`}>{pace.newDone}</b>
                      <span className="text-sm"> ／ {pace.newTarget}問</span>
                    </>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">復習（残り）</dt>
                <dd>
                  <b className={`text-2xl ${boxes.due === 0 ? 'text-emerald-600' : ''}`}>{boxes.due}</b>
                  <span className="text-sm">問</span>
                </dd>
              </div>
            </dl>
            <p className="mt-2 text-xs text-slate-500">
              {pace.deadline === LAP_DAY
                ? `${monthDay(EXAM_DAY)}に受けるとして、${monthDay(LAP_DAY)}までに全問（あと${pace.unseen}問）を一度解き終えるペースです。そのあとの4週間は復習と仕上げに使います。`
                : `${monthDay(pace.deadline)}までに、まだ解いていない問題（あと${pace.unseen}問）を一度解き終えるペースです。`}
              {pace.newTarget > 0 && '「すぐ始める」で、復習のあとに新しい問題が出ます。'}
            </p>
          </div>
        )}
        <div className="mt-3">
          <div className="flex items-baseline justify-between text-sm">
            <span className="font-bold">解いたことのある問題</span>
            <span className="tabular-nums">
              <b className="text-base">{solved}</b> ／ {pool.length}問（{percent(solvedRate)}）
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded bg-slate-100">
            <div className="h-full bg-brand-600" style={{ width: `${(solvedRate ?? 0) * 100}%` }} />
          </div>
        </div>
      </section>

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="text-sm text-slate-500">正答率（直近{RECENT_LIMIT}回）</h2>
        <p className="mt-1 flex items-baseline gap-2">
          <b className="text-3xl">{percent(rate(overall.recent))}</b>
          <span className="text-sm text-slate-500">
            {overall.recent.attempts}回・通算 {percent(rate(overall.total))}
          </span>
        </p>
        <ul className="mt-3 space-y-3">
          {(['commercial', 'industrial'] as const).map((field) => {
            const a = byField.recent.get(field) ?? { attempts: 0, correct: 0 }
            const r = rate(a)
            const total = rate(byField.total.get(field) ?? { attempts: 0, correct: 0 })
            return (
              <li key={field}>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-bold">{FIELD_NAMES[field]}</span>
                  <span>
                    <b className="text-base">{percent(r)}</b>
                    <span className="ml-2 text-slate-500">
                      {a.attempts}回・通算 {percent(total)}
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
          合格ラインは70％です。直近{RECENT_LIMIT}回の解答で出しています（同じ日に同じ問題を解き直した分は、1回目だけを数えます）。復習が多い時期は、前にまちがえた問題が多く出るので低めに出ます。
        </p>
      </section>

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="text-sm text-slate-500">大問別の正答率（直近{RECENT_LIMIT}回）</h2>
        <ul className="mt-2 space-y-2">
          {EXAM_PARTS.map((part) => {
            const a = byPart.recent.get(part.id) ?? { attempts: 0, correct: 0 }
            const r = rate(a)
            const total = rate(byPart.total.get(part.id) ?? { attempts: 0, correct: 0 })
            return (
              <li key={part.id}>
                <div className="flex items-baseline justify-between text-sm">
                  <span>
                    <b>{part.name}</b>
                    <span className="ml-2 text-xs text-slate-500">
                      {part.summary}・{part.points}点
                    </span>
                  </span>
                  <span className="shrink-0">
                    <b>{percent(r)}</b>
                    <span className="ml-2 inline-block w-10 text-right text-xs text-slate-500">{a.attempts}回</span>
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded bg-slate-100">
                    <div className={`h-full ${r !== null && r >= 0.7 ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${(r ?? 0) * 100}%` }} />
                  </div>
                  <span className="w-16 shrink-0 text-right text-xs text-slate-400">通算 {percent(total)}</span>
                </div>
              </li>
            )
          })}
        </ul>
        <p className="mt-2 text-xs text-slate-500">配点の大きい大問から、70％を超えるようにしていきます。大問は「範囲を選ぶ」でしぼれます。</p>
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
              <div className="whitespace-nowrap text-slate-500">{cell.label}</div>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-slate-500">正解すると次の箱へ進み、復習の間隔が 1・3・7・14・30日 と延びます。間違えると箱1に戻ります。日付は朝4時に切り替わります。</p>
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
