import { Link, useNavigate } from 'react-router'
import { InstallHint } from '../components/InstallHint'
import { allQuestions, questionById, sisterUnits, topicById } from '../data'
import { weeklyDrills } from '../domain/examFlow'
import { EXAM_PARTS, normalizeParts, partNames } from '../domain/examPart'
import { daysBetween, studyDay, sweepStaleDay } from '../domain/leitner'
import { EXAM_DAY, EXAM_DAY_TENTATIVE, GOAL_DAY, LAP_DAY, dailyPace, firstCorrectDays, paceForecast } from '../domain/pace'
import type { PaceForecast } from '../domain/pace'
import type { SessionState, SetupOptions } from '../domain/records'
import { REVIEW_LIMIT, beginEndless, initialSetup, matchSetup, nextNewTopic, pickForReview, playable, reviewPool } from '../domain/session'
import {
  RECENT_LIMIT,
  accuracyByTopic,
  accuracyOf,
  firstAttempts,
  rate,
  recentAttempts,
  recentAttemptsByTopic,
  studyCalendar,
  studyStreak,
  summarizeBoxes,
  weakTopics,
} from '../domain/stats'
import { useStudyData } from '../hooks/useStudyData'
import { unitAttempts, unitPool } from '../domain/sisters'
import { repo } from '../storage'

/** 「2027-02-14」を「2月14日」に */
function monthDay(day: string): string {
  return `${Number(day.slice(5, 7))}月${Number(day.slice(8, 10))}日`
}

/** 切り捨てで出す（69.6％を「70％」と出すと、70％未満の色と食い違うため）。小さな数を足すのは、29／100 が 28.99… になって 28％ と出るのを防ぐため */
export function percent(value: number | null): string {
  return value === null ? '—' : `${Math.floor(value * 100 + 1e-9)}％`
}

/** 直近のペースの見込みを1〜2文で（docs/plan.md 6章71）。target は今日の目安 */
export function forecastText(f: PaceForecast, target: number): string {
  if (f.solved === 0) {
    return `この${f.days}日は、新しく正解した問題がありません。このままだと、${monthDay(f.deadline)}に${f.left}問が残ります。`
  }
  const perDay = Math.round((f.solved / f.days) * 10) / 10
  const pace = `この${f.days}日のペース（1日 約${perDay}問）`
  if (f.left > 0 || f.finishDay === null) {
    return `${pace}だと、${monthDay(f.deadline)}に約${f.left}問が残ります。間に合わせるには、1日${target}問です。`
  }
  const margin = daysBetween(f.finishDay, f.deadline)
  return `${pace}なら、${monthDay(f.finishDay)}ごろに全問を一度は正解できます（${margin === 0 ? '期限の日' : `期限の${monthDay(f.deadline)}の${margin}日前`}）。`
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
  // 数えるときは、姉妹問題の組を1問とする（docs/plan.md 6章41）。出題には pool と sisterUnits を渡す
  const units = unitPool(pool, sisterUnits)
  // 「今日の復習」は、「すぐ始める」と同じ範囲（前回選んだ範囲）だけを数えて出す（docs/plan.md 6章91）。範囲の外の分は、数だけを添える
  const reviewQuestions = reviewPool(pool, data.settings.lastSetup)
  const reviewDue = summarizeBoxes(unitPool(reviewQuestions, sisterUnits), data.cards, today).due
  const dueOutside = summarizeBoxes(units, data.cards, today).due - reviewDue
  // 正答率は直近の解答で出す（はじめのころのまちがいが、いつまでも残らないように）。初見はいちばん本番に近い数字
  const recent = recentAttempts(data.attempts, questionById)
  const first = firstAttempts(unitAttempts(data.attempts, allQuestions, sisterUnits), questionById)
  const overall = { recent: accuracyOf(recent), first: accuracyOf(first) }
  // 苦手論点は、論点ごとの直近の解答で決める（記録画面と同じ）
  const byTopic = accuracyByTopic(recentAttemptsByTopic(data.attempts, questionById), questionById)
  const weak = weakTopics(byTopic).filter((id) => pool.some((q) => q.topic === id))
  // 「すぐ始める」の範囲：前回「範囲を選ぶ」で選んだ範囲。初めてならすべての論点
  const setup = initialSetup(pool, data.settings.lastSetup)
  const matchedQuestions = matchSetup(pool, setup)
  const matched = unitPool(matchedQuestions, sisterUnits).length
  // 論点の順に出すときだけ、次に出る新しい問題の論点を添える（ふだんは範囲の中からばらばらに出す）
  const nextTopic = setup.order === 'topic' ? nextNewTopic(matchedQuestions, data.cards) : null
  // 大問でしぼったときに1問もなくなる論点は、選んだ数に入れない
  const matchedTopics = new Set(matchedQuestions.map((q) => q.topic)).size
  const allTopicIds = [...new Set(pool.map((q) => q.topic))]
  const allTopics = setup.topics.length === allTopicIds.length
  const setupParts = normalizeParts(setup.parts)
  // 大きく出すのは1回目の受験までの日数。3月31日（合格の期限）までは小さく添える（docs/plan.md 6章55）
  const examLeft = daysBetween(today, EXAM_DAY)
  const daysLeft = daysBetween(today, GOAL_DAY)
  const attemptsByUnit = unitAttempts(data.attempts, pool, sisterUnits)
  // 1日の目安は「一度でも正解した問題」で数える（まちがえた問題は、復習で正解したときに進む。docs/plan.md 6章15）
  const pace = dailyPace(units, attemptsByUnit, today)
  // 直近のペースで期限に間に合うか（目安は毎日出し直すので、遅れは目安からは見えない。docs/plan.md 6章71）
  const forecast = paceForecast(units, attemptsByUnit, today)
  // 今週解いた大問まるごとの本数（週の目安は examFlow.ts。docs/plan.md 6章71・91）
  const drills = weeklyDrills(data.examAttempts, today)
  const solvedToday = pace?.done ?? 0
  const solveLeft = pace ? Math.max(0, pace.target - pace.done) : 0
  const dayDone = reviewDue === 0 && solveLeft === 0
  const streak = studyStreak(new Set(data.attempts.map((a) => a.day)), today)
  const calendar = studyCalendar(data.attempts, today)
  // 一度でも正解した問題の割合（全問を一度は自力で解けたか）
  const solved = firstCorrectDays(units, attemptsByUnit).size
  const solvedRate = units.length === 0 ? null : solved / units.length
  const excludeRevised = data.settings.lastSetup?.excludeRevised ?? false

  /** 問数を決めない出題を始める（「前回選んだ範囲」は変えない） */
  const startWith = async (options: SetupOptions) => {
    const next = beginEndless({ pool, cards: data.cards, attempts: data.attempts, units: sisterUnits }, options, new Date())
    if (!next) return
    await repo.saveSession(next)
    navigate('/play')
  }
  const startTopic = (topic: string) => startWith({ topics: [topic], excludeRevised })

  const startReview = async () => {
    const picked = pickForReview(reviewQuestions, data.cards, today, Math.random, sisterUnits)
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
      <InstallHint />
      <section className="rounded-xl bg-white p-4 shadow-sm">
        {/* 今日の目安は、ノルマに見えないよう1行で控えめに出す（過去問道場のように、主役は「解き始める」ボタン） */}
        <p className="mb-2 text-sm text-slate-500 tabular-nums">
          {pace === null || pace.target === 0 ? (
            reviewDue > 0 ? (
              <>今日の復習 {reviewDue}問</>
            ) : (
              '今日の復習はありません'
            )
          ) : dayDone ? (
            <span className="text-emerald-700">今日の目安は済みました（新しく正解 {solvedToday}問）</span>
          ) : (
            <>
              今日の目安：{reviewDue > 0 && <>復習 {reviewDue}問・</>}新しく正解 {solvedToday}／{pace.target}問
            </>
          )}
        </p>
        <div className="space-y-2">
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
            {/* 6つ全部を選んだときは、しぼっていないのと同じなので大問の名前を並べない */}
            {setupParts.length > 0 && setupParts.length < EXAM_PARTS.length && `の${partNames(setupParts)}向け`}（{matched}問
            {setup.excludeRevised && <b className="text-amber-700">・2027年改定の問題を除く</b>}）。
            {/* 出す順の説明は、ふだんと違う「論点の順」のときだけ */}
            {nextTopic !== null && <>新しい問題は論点の順に出します（次は「{topicById.get(nextTopic)?.name ?? nextTopic}」）。</>}
            {/* 「すぐ始める」は範囲の中からランダムに出す。期日の来た問題をまとめて出すのは「今日の復習だけ」（方針書6章40） */}
            {reviewDue > 0 && '期日の来た復習は「今日の復習だけ」で出ます。'}
            {reviewDue > REVIEW_LIMIT && `「今日の復習だけ」は1回${REVIEW_LIMIT}問までです。`}
            {dueOutside > 0 && `選んだ範囲の外に、期日の来た復習が${dueOutside}問あります（範囲に入れると出ます）。`}
            {/* 直前の総ざらい（方針書6章64）：ふだんは出ない習得済みの問題が復習に入るので、わけを書く */}
            {sweepStaleDay(today) !== null && '試験が近いので、習得済みでしばらく解いていない問題も、復習に少しずつ入ります。'}
          </p>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => void startReview()}
              disabled={reviewDue === 0}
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
          <span className="mt-1 block text-sm tabular-nums">
            今週：大問 <b>{drills.drills}</b>
            {drills.target !== null && <>／{drills.target}</>}本{drills.mocks > 0 && <>・模試 {drills.mocks}回</>}
            {drills.target !== null && <span className="ml-1 text-xs text-slate-500">（目安は週{drills.target}本）</span>}
          </span>
        </span>
        <span className="shrink-0 text-brand-700" aria-hidden="true">›</span>
      </Link>

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="text-sm text-slate-500">目標：2027年3月中に合格</h2>
        {examLeft >= 0 ? (
          <>
            <p className="mt-1">
              {examLeft === 0 ? (
                <b>今日が1回目の受験日です</b>
              ) : (
                <>
                  1回目の受験まで あと <b className="text-2xl">{examLeft}</b> 日
                </>
              )}
            </p>
            <p className="text-sm text-slate-500">
              受験日：{monthDay(EXAM_DAY)}
              {EXAM_DAY_TENTATIVE ? '（予約前の仮の日）' : ''}
            </p>
            <p className="text-sm text-slate-500">3月31日（合格の期限）まで あと{daysLeft}日</p>
          </>
        ) : (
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
        )}
        <p className="mt-1 text-xs text-slate-500">ネット試験は3月4日〜31日。1回目は3月中旬までに受けると、受け直しができます。</p>
        {pace && (
          <p className="mt-2 text-xs text-slate-500">
            「新しく正解」は、まだ一度も正解していない問題を正解した数です（新しい問題でも、前にまちがえた問題の復習でも数えます）。目安は、
            {pace.deadline === LAP_DAY
              ? `${monthDay(EXAM_DAY)}に受けるとして、${monthDay(LAP_DAY)}（受験日の3週間前）までに全問（あと${pace.unsolved}問）を一度は正解するペースです。残りの3週間は、復習と大問まるごと・模試にあてます。`
              : `${monthDay(pace.deadline)}までに、まだ正解していない問題（あと${pace.unsolved}問）を一度は正解するペースです。`}
          </p>
        )}
        <div className="mt-3">
          <div className="flex items-baseline justify-between text-sm">
            <span className="font-bold">一度は正解した問題</span>
            <span className="tabular-nums">
              <b className="text-base">{solved}</b> ／ {units.length}問（{percent(solvedRate)}）
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded bg-slate-100">
            <div className="h-full bg-brand-600" style={{ width: `${(solvedRate ?? 0) * 100}%` }} />
          </div>
          {forecast && pace && (
            <p className={`mt-2 text-sm ${forecast.left > 0 ? 'text-amber-700' : 'text-slate-600'}`}>{forecastText(forecast, pace.target)}</p>
          )}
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
        {/* 正答率・大問別・復習箱のくわしい数字は記録の画面へ移した（ホームを短くするため。docs/plan.md 6章46） */}
        <Link to="/records" className="mt-3 flex min-h-11 items-center justify-between gap-2 border-t border-slate-100 pt-3 text-sm">
          <span>
            正答率（直近{RECENT_LIMIT}回） <b className="text-base">{percent(rate(overall.recent))}</b>
            <span className="ml-2 text-slate-500">初見 {percent(rate(overall.first))}</span>
          </span>
          <span className="shrink-0 font-bold text-brand-700">大問別・復習箱は記録で ›</span>
        </Link>
      </section>
    </div>
  )
}
