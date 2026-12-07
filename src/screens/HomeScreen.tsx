import { Link, useNavigate } from 'react-router'
import { FIELD_NAMES, allQuestions, questionById, topicById, topics } from '../data'
import { EXAM_PARTS, normalizeParts, partNames } from '../domain/examPart'
import type { ExamPart } from '../domain/examPart'
import { daysBetween, studyDay } from '../domain/leitner'
import { EXAM_DAY, GOAL_DAY, LAP_DAY, dailyPace } from '../domain/pace'
import type { SessionState, SetupOptions } from '../domain/records'
import { REVIEW_LIMIT, initialSetup, matchSetup, nextNewTopic, pickForReview, playable, startEndless } from '../domain/session'
import {
  RECENT_LIMIT,
  accuracyByField,
  accuracyByPart,
  accuracyByTopic,
  accuracyOf,
  dueForecast,
  rate,
  recentAttempts,
  recentAttemptsByTopic,
  studyCalendar,
  studyStreak,
  summarizeBoxes,
  weakTopics,
} from '../domain/stats'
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

/** 学習カレンダーのマスの色（その日に解いた回数で濃くする） */
function calendarColor(count: number): string {
  if (count === 0) return 'bg-slate-100'
  if (count < 10) return 'bg-teal-200'
  if (count < 30) return 'bg-teal-400'
  return 'bg-teal-600'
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
  const poolIds = new Set(pool.map((q) => q.id))
  const boxes = summarizeBoxes(pool, data.cards, today)
  const forecast = dueForecast(pool, data.cards, today)
  // 正答率は直近の解答で出し、通算は小さく添える（はじめのころのまちがいが、いつまでも残らないように）
  const recent = recentAttempts(data.attempts, questionById)
  const overall = { recent: accuracyOf(recent), total: accuracyOf(data.attempts.filter((a) => questionById.has(a.questionId))) }
  const byField = { recent: accuracyByField(recent, questionById), total: accuracyByField(data.attempts, questionById) }
  const byPart = { recent: accuracyByPart(recent, questionById), total: accuracyByPart(data.attempts, questionById) }
  // 苦手論点は、論点ごとの直近の解答で決める（記録画面と同じ）
  const byTopic = accuracyByTopic(recentAttemptsByTopic(data.attempts, questionById), questionById)
  const weak = weakTopics(byTopic).filter((id) => pool.some((q) => q.topic === id))
  // 「すぐ始める」の範囲：前回「範囲を選ぶ」で選んだ範囲。初めてならすべての論点
  const setup = initialSetup(pool, data.settings.lastSetup)
  const matchedQuestions = matchSetup(pool, setup)
  const matched = matchedQuestions.length
  // 次に出る新しい問題の論点（新しい問題は論点の並びの上から出す）
  const nextTopic = nextNewTopic(matchedQuestions, data.cards)
  // 大問でしぼったときに1問もなくなる論点は、選んだ数に入れない
  const matchedTopics = new Set(matchedQuestions.map((q) => q.topic)).size
  // 「すぐ始める」は範囲の中の問題しか出さないので、範囲の外にある期日の問題は「今日の復習だけ」で出す
  const dueOutside = boxes.due - summarizeBoxes(matchedQuestions, data.cards, today).due
  const allTopicIds = [...new Set(pool.map((q) => q.topic))]
  const allTopics = setup.topics.length === allTopicIds.length
  const setupParts = normalizeParts(setup.parts)
  const daysLeft = daysBetween(today, GOAL_DAY)
  const pace = dailyPace(pool, data.cards, data.attempts, today)
  // 今日解いた問題（新しい問題と、それ以外＝復習や解き直し）
  const answeredToday = new Set(data.attempts.filter((a) => a.day === today && poolIds.has(a.questionId)).map((a) => a.questionId)).size
  const newDone = pace?.newDone ?? 0
  const newLeft = pace ? Math.max(0, pace.newTarget - pace.newDone) : 0
  const doneToday = answeredToday
  const planToday = doneToday + boxes.due + newLeft
  const dayDone = boxes.due === 0 && newLeft === 0
  const streak = studyStreak(new Set(data.attempts.map((a) => a.day)), today)
  const calendar = studyCalendar(data.attempts, today)
  // 一度でも解いた問題の割合（全問を一巡できているか）
  const solved = pool.length - boxes.unseen
  const solvedRate = pool.length === 0 ? null : solved / pool.length
  const draft = allQuestions.filter((q) => q.status === 'draft').length
  const verified = allQuestions.filter((q) => q.status === 'verified').length
  const excludeRevised = data.settings.lastSetup?.excludeRevised ?? false

  /** 問数を決めない出題を始める（「前回選んだ範囲」は変えない） */
  const startWith = async (options: SetupOptions) => {
    const next = startEndless(pool, data.cards, options, new Date())
    if (!next) return
    await repo.saveSession(next)
    navigate('/play')
  }
  const startPart = (part: ExamPart) => startWith({ topics: allTopicIds, excludeRevised, parts: [part] })
  const startTopic = (topic: string) => startWith({ topics: [topic], excludeRevised })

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
        <h2 className="text-sm text-slate-500">今日の分</h2>
        <dl className="mt-2 space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-sm font-bold">① 復習</dt>
            <dd className="tabular-nums">
              {boxes.due === 0 ? (
                <b className="text-emerald-700">終わりました</b>
              ) : (
                <>
                  残り <b className="text-2xl">{boxes.due}</b>
                  <span className="text-sm">問</span>
                </>
              )}
            </dd>
          </div>
          {pace && (
            <div className="flex items-baseline justify-between gap-2">
              <dt className="text-sm font-bold">② 新しい問題</dt>
              <dd className="tabular-nums">
                {pace.newTarget === 0 ? (
                  <b className="text-emerald-700">全問解き終えました</b>
                ) : (
                  <>
                    <b className={`text-2xl ${newLeft === 0 ? 'text-emerald-700' : ''}`}>{newDone}</b>
                    <span className="text-sm"> ／ {pace.newTarget}問</span>
                  </>
                )}
              </dd>
            </div>
          )}
        </dl>
        <div className="mt-2 h-2 overflow-hidden rounded bg-slate-100" aria-hidden="true">
          <div className={`h-full ${dayDone ? 'bg-emerald-500' : 'bg-brand-600'}`} style={{ width: `${planToday === 0 ? 0 : (doneToday / planToday) * 100}%` }} />
        </div>
        {dayDone && <p className="mt-2 text-sm font-bold text-emerald-700">今日の分は終わりました。続けて解いてもかまいません。</p>}
        <div className="mt-3 space-y-2">
          <button
            type="button"
            onClick={() => void startWith(setup)}
            disabled={matched === 0}
            className="block w-full rounded-lg bg-brand-700 py-4 text-center text-lg font-bold text-white disabled:bg-slate-200 disabled:text-slate-500"
          >
            すぐ始める
          </button>
          <p className="text-sm text-slate-500">
            範囲：{allTopics ? 'すべての論点' : `前回選んだ${matchedTopics}論点`}
            {setupParts.length > 0 && `の${partNames(setupParts)}向け`}（{matched}問
            {setup.excludeRevised && <b className="text-amber-700">・2027年改定の問題を除く</b>}）。復習の期日が来た問題から先に出し、そのあと新しい問題を論点の順に出します
            {nextTopic !== null && <>（次は「{topicById.get(nextTopic)?.name ?? nextTopic}」）</>}。
            {dueOutside > 0 && `この範囲の外にも、期日の来た問題が${dueOutside}問あります（「今日の復習だけ」で出ます）。`}
            {boxes.due > REVIEW_LIMIT && `「今日の復習だけ」は1回${REVIEW_LIMIT}問までです。`}
          </p>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => void startReview()}
              disabled={boxes.due === 0}
              className="rounded-lg border border-brand-700 py-3 text-center font-bold text-brand-700 disabled:border-0 disabled:bg-slate-200 disabled:text-slate-500"
            >
              今日の復習だけ
            </button>
            <Link to="/setup" className="rounded-lg border border-brand-700 py-3 text-center font-bold text-brand-700">
              範囲を選ぶ
            </Link>
          </div>
        </div>
        {weak.length > 0 && (
          <div className="mt-4 border-t border-slate-100 pt-3">
            <h3 className="text-sm font-bold">苦手な論点</h3>
            <ul className="mt-1 space-y-1 text-sm">
              {weak.slice(0, 2).map((id) => {
                const a = byTopic.get(id)
                return (
                  <li key={id} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1">{topicById.get(id)?.name ?? id}</span>
                    <span className="font-bold text-rose-700">{a ? percent(rate(a)) : ''}</span>
                    <button type="button" onClick={() => void startTopic(id)} className="h-10 shrink-0 rounded-lg border border-brand-700 px-3 text-sm font-bold text-brand-700">
                      解く
                    </button>
                  </li>
                )
              })}
            </ul>
            {weak.length > 2 && (
              <Link to="/records" className="mt-1 inline-flex h-10 items-center text-sm font-bold text-brand-700">
                ほかに{weak.length - 2}論点あります（記録で見る ›）
              </Link>
            )}
          </div>
        )}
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
          <p className="mt-2 text-xs text-slate-500">
            新しい問題の目安は、
            {pace.deadline === LAP_DAY
              ? `${monthDay(EXAM_DAY)}に受けるとして、${monthDay(LAP_DAY)}までに全問（あと${pace.unseen}問）を一度解き終えるペースです。2月からは一問一答を復習だけにして、大問まるごと・模試に時間を回します。`
              : `${monthDay(pace.deadline)}までに、まだ解いていない問題（あと${pace.unseen}問）を一度解き終えるペースです。`}
          </p>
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
        <div className="mt-4">
          <div className="flex items-baseline justify-between text-sm">
            <span className="font-bold">続けた日数</span>
            <span>
              <b className="text-base tabular-nums">{streak.days}</b>日
              {!streak.today && streak.days > 0 && <span className="ml-1 text-xs text-slate-500">（今日解くと{streak.days + 1}日）</span>}
            </span>
          </div>
          {/* 直近5週間。解いた回数でマスを濃くする */}
          <table className="mt-2 w-full table-fixed border-separate border-spacing-1 text-center text-[11px] text-slate-500">
            <thead>
              <tr>
                {['月', '火', '水', '木', '金', '土', '日'].map((w) => (
                  <th key={w} className="font-normal">
                    {w}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {calendar.map((week) => (
                <tr key={week[0]?.day}>
                  {week.map((d) => (
                    <td
                      key={d.day}
                      title={`${monthDay(d.day)}：${d.count}回`}
                      className={`h-6 rounded ${d.future ? '' : calendarColor(d.count)} ${d.day === today ? 'ring-2 ring-brand-700' : ''}`}
                    >
                      <span className="sr-only">
                        {monthDay(d.day)} {d.count}回
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-xs text-slate-500">1週間に1日までなら、休んでも続けた日数は切れません。マスは解いた回数が多い日ほど濃くなります。</p>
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
        <ul className="mt-2 space-y-1">
          {EXAM_PARTS.map((part) => {
            const a = byPart.recent.get(part.id) ?? { attempts: 0, correct: 0 }
            const r = rate(a)
            const total = rate(byPart.total.get(part.id) ?? { attempts: 0, correct: 0 })
            const low = r !== null && r < 0.7
            const available = matchSetup(pool, { topics: allTopicIds, excludeRevised, parts: [part.id] }).length > 0
            return (
              <li key={part.id}>
                {/* 行を押すと、その大問の練習になる問題だけを解く（「前回選んだ範囲」は変えない） */}
                <button
                  type="button"
                  onClick={() => void startPart(part.id)}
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
                    <span className="w-16 shrink-0 text-right text-xs text-slate-500">通算 {percent(total)}</span>
                    <span className={`w-12 shrink-0 text-right text-xs font-bold text-brand-700 ${low ? '' : 'opacity-60'}`}>{low ? '練習 ›' : '›'}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        <p className="mt-2 text-xs text-slate-500">配点の大きい大問から、70％を超えるようにしていきます。行を押すと、その大問の練習になる問題だけを解けます。</p>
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
        <p className="mt-2 text-sm">
          これからの復習：明日 <b className="tabular-nums">{forecast.tomorrow}</b>問・7日以内 <b className="tabular-nums">{forecast.week}</b>問
        </p>
        <p className="mt-2 text-xs text-slate-500">
          初めて正解した問題は3日後に出ます。そのあと期日に正解するたびに7・14・30日後へ延び、30日後にも正解すると習得（もう出ません）。まちがえると翌日にもう一度出ます。期日より前に正解しても、箱は進みません。日付は朝4時に切り替わります。
        </p>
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
