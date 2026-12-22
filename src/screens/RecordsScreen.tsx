import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { AiReportPanel } from '../components/AiReportPanel'
import { AccountKinds, CorrectAnswer } from '../components/AnswerView'
import { GistSyncPanel } from '../components/GistSyncPanel'
import { describeKeypadMiss } from '../components/keypadTaps'
import { MasteryBar, MasteryLegend } from '../components/MasteryBar'
import { AccuracySection, PartAccuracySection, ReviewBoxSection } from '../components/StudyStats'
import { Explanation } from '../components/Explanation'
import { allQuestions, questionById, sisterUnits, topicById, topics } from '../data'
import type { ExamPart } from '../domain/examPart'
import type { Question } from '../domain/types'
import { studyDay } from '../domain/leitner'
import { unpackText } from '../domain/packed'
import { buildExport, mergeRecords, parseExport } from '../domain/records'
import type { SessionState } from '../domain/records'
import { beginEndless, playable } from '../domain/session'
import {
  MISTAKE_DAYS,
  REPEAT_MISS_DAYS,
  TOPIC_RECENT_LIMIT,
  WEAK_MIN_ATTEMPTS,
  accuracyByTopic,
  coverageByTopic,
  firstAttempts,
  masteryByTopic,
  rate,
  recentAttemptsByTopic,
  recentMistakes,
  repeatedMisses,
  weakTopics,
} from '../domain/stats'
import { useStudyData } from '../hooks/useStudyData'
import { unitAttempts, unitPool } from '../domain/sisters'
import { repo } from '../storage'
import { loadUiPref, saveUiPref } from '../storage/uiPrefs'
import { KEYPAD_MISS_LIMIT, clearKeypadMisses, loadKeypadMisses } from '../storage/keypadLog'
import { percent } from './HomeScreen'

/** まちがいノート・くり返しまちがえる問題の1行。押すと、正解と解説を読み直せる */
function NoteRow({ question: q, mark, markClass, markLabel, day }: { question: Question; mark: string; markClass: string; markLabel?: string; day: string }) {
  return (
    <li>
      <details className="group py-2">
        <summary className="flex cursor-pointer list-none gap-2 [&::-webkit-details-marker]:hidden">
          <span className={`w-5 shrink-0 text-center font-bold tabular-nums ${markClass}`} aria-label={markLabel}>
            {mark}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs text-slate-500">
              {markLabel ? `${markLabel}・最後は` : ''}
              {Number(day.slice(5, 7))}月{Number(day.slice(8, 10))}日・{topicById.get(q.topic)?.name ?? q.topic}・{q.id}
            </span>
            <span className="line-clamp-2 group-open:line-clamp-none">{q.question}</span>
          </span>
          <span className="shrink-0 self-center text-xs font-bold text-brand-700 group-open:hidden">解説</span>
        </summary>
        <div className="mt-2 ml-7 space-y-3 rounded-lg bg-slate-50 p-3">
          {q.context && <p className="whitespace-pre-wrap rounded bg-white p-2 text-sm leading-relaxed">{q.context}</p>}
          <div>
            <h3 className="mb-1 text-xs font-bold text-slate-500">正解</h3>
            <CorrectAnswer question={q} />
          </div>
          <div>
            <h3 className="mb-1 text-xs font-bold text-slate-500">解説</h3>
            <Explanation question={q} className="text-sm" />
            <AccountKinds question={q} />
          </div>
        </div>
      </details>
    </li>
  )
}

export function RecordsScreen() {
  const navigate = useNavigate()
  const { data, error, reload } = useStudyData()
  const [message, setMessage] = useState<string | null>(null)
  const [lastExportDay, setLastExportDay] = useState(() => loadUiPref('lastExportDay'))
  const fileInput = useRef<HTMLInputElement>(null)

  if (error) return <div className="rounded-xl bg-white p-4 text-slate-600 shadow-sm">記録の保存領域が使えません（{error}）。</div>
  if (!data) return <div className="p-4 text-slate-500">読み込み中…</div>

  // 論点ごとの正答率と苦手の判定は、論点ごとの直近の解答で出す（同じ日の解き直しは1回目だけ）。通算は小さく添える
  const byTopic = accuracyByTopic(recentAttemptsByTopic(data.attempts, questionById), questionById)
  // 初見正答率：各問題をはじめて解いたときだけで出す（本番に近い数字）
  // 姉妹問題の組は1問と数える（docs/plan.md 6章41）
  const byTopicFirst = accuracyByTopic(firstAttempts(unitAttempts(data.attempts, allQuestions, sisterUnits), questionById), questionById)
  const weak = weakTopics(byTopic)
  const today = studyDay(new Date())
  const mistakes = recentMistakes(data.attempts, questionById, today)
  const repeated = repeatedMisses(data.attempts, questionById)
  // 論点ごとに、一度でも解いた問題の数（過去問道場の「達成度」にあたる）
  const pool = playable(allQuestions, data.settings.includeDraft)
  const units = unitPool(pool, sisterUnits)
  const coverage = coverageByTopic(units, data.cards)
  // 論点ごとの定着度（復習箱のどこまで進んだか）
  const mastery = masteryByTopic(units, data.cards)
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
    // すぐ取り消すと、iPhone で保存する前にファイルが消えることがある（docs/plan.md 6章90）
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    saveUiPref('lastExportDay', studyDay(now))
    setLastExportDay(studyDay(now))
    setMessage(`記録を書き出しました（解答 ${records.attempts.length}件、疑義 ${records.flags.length}件）。`)
  }

  const importRecords = async (file: File) => {
    try {
      // 同期用の Gist から落とした、圧縮したファイルも読める（docs/plan.md 6章63）
      const parsed = parseExport(JSON.parse(await unpackText(await file.text())))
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
    const next = beginEndless({ pool, cards: data.cards, attempts: data.attempts, units: sisterUnits }, { topics: [topicId], excludeRevised: data.settings.lastSetup?.excludeRevised ?? false }, new Date())
    if (!next) return
    await repo.saveSession(next)
    navigate('/play')
  }

  /** 大問別の正答率の行から、その大問の練習になる問題だけを解く（前回「範囲を選ぶ」で選んだ範囲は変えない。出す順は前回のまま） */
  const practicePart = async (part: ExamPart) => {
    const last = data.settings.lastSetup
    const options = { topics: [...new Set(pool.map((q) => q.topic))], excludeRevised: last?.excludeRevised ?? false, parts: [part], ...(last?.order ? { order: last.order } : {}) }
    const next = beginEndless({ pool, cards: data.cards, attempts: data.attempts, units: sisterUnits }, options, new Date())
    if (!next) return
    await repo.saveSession(next)
    navigate('/play')
  }

  /** まちがいノートの問題を、まとめて解き直す（「まちがえた問題だけ解き直す」と同じ。問数を決める出題） */
  const retry = async (questionIds: string[]) => {
    if (questionIds.length === 0) return
    const next: SessionState = { mode: 'retry', questionIds, index: 0, results: [], startedAt: new Date().toISOString() }
    await repo.saveSession(next)
    navigate('/play')
  }
  const retryMistakes = () => retry(mistakes.map((m) => m.questionId))

  const toggleDraft = async (includeDraft: boolean) => {
    await repo.saveSettings({ ...data.settings, includeDraft })
    reload()
  }

  return (
    <div className="space-y-4">
      {/* 正答率・大問別・復習箱は、2026-12-08 にホームから移した（docs/plan.md 6章46） */}
      <AccuracySection attempts={data.attempts} />
      <PartAccuracySection attempts={data.attempts} pool={pool} excludeRevised={data.settings.lastSetup?.excludeRevised ?? false} onPart={(part) => void practicePart(part)} />

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">苦手論点</h2>
        {weak.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">
            {WEAK_MIN_ATTEMPTS}回以上解いて、直近の正答率が70％未満の論点が、ここに出ます。いまはありません。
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
        <h2 className="font-bold">まちがいノート（{mistakes.length}）</h2>
        {mistakes.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">直近{MISTAKE_DAYS}日に解いて、最後にまちがえた（「わからない」をふくむ）問題がここに並びます。いまはありません。</p>
        ) : (
          <>
            <p className="mt-1 text-xs text-slate-500">
              直近{MISTAKE_DAYS}日に解いて、最後にまちがえた問題です。あとで正解すると外れます。行を押すと、正解と解説を読み直せます。
            </p>
            <button type="button" onClick={() => void retryMistakes()} className="mt-2 h-12 w-full rounded-lg border border-brand-700 font-bold text-brand-700">
              この{mistakes.length}問を解き直す
            </button>
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {mistakes.map((m) => {
                const q = questionById.get(m.questionId)
                if (!q) return null
                return (
                  <NoteRow
                    key={m.questionId}
                    question={q}
                    mark={m.result === 'wrong' ? '×' : '？'}
                    markClass={m.result === 'wrong' ? 'text-rose-700' : 'text-slate-500'}
                    day={m.day}
                  />
                )
              })}
            </ul>
            <p className="mt-1 text-xs text-slate-500">解き直しで正解しても、復習の予定は変わりません（期日が来たら復習に出ます）。</p>
          </>
        )}
      </section>

      {/* まちがえた日が3日以上ある問題（docs/plan.md 6章63）。復習箱は箱1に戻すだけで、何度も戻っている問題は見えないため */}
      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">くり返しまちがえる問題（{repeated.length}）</h2>
        {repeated.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">まちがえた日（「わからない」をふくむ）が{REPEAT_MISS_DAYS}日以上ある問題が、ここに並びます。いまはありません。</p>
        ) : (
          <>
            <p className="mt-1 text-xs text-slate-500">
              まちがえた日が{REPEAT_MISS_DAYS}日以上ある問題です。解説を読み直すか、教科書のその論点に戻るのがおすすめです。最後にまちがえたあと、日を変えて2回正解すると外れます。
            </p>
            <button type="button" onClick={() => void retry(repeated.map((r) => r.questionId))} className="mt-2 h-12 w-full rounded-lg border border-brand-700 font-bold text-brand-700">
              この{repeated.length}問を解き直す
            </button>
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {repeated.map((r) => {
                const q = questionById.get(r.questionId)
                if (!q) return null
                return <NoteRow key={r.questionId} question={q} mark={`${r.missDays}`} markClass="text-rose-700" day={r.day} markLabel={`${r.missDays}日まちがえた`} />
              })}
            </ul>
          </>
        )}
      </section>

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">論点ごとの正答率と進み具合</h2>
        <p className="mt-1 text-xs text-slate-500">
          正答率は論点ごとの直近{TOPIC_RECENT_LIMIT}回（同じ日の解き直しは1回目だけ）で出し、「初見」（各問題をはじめて解いたときだけの正答率。本番に近い数字）を小さく添えています。帯は、その論点の問題が復習でどこまで進んだかです（不安定＝まちがえたばかり・はじめて正解したばかり、定着しかけ＝7日以上あけても正解、習得＝30日あけても正解）。
        </p>
        <div className="mt-2">
          <MasteryLegend />
        </div>
        <ul className="mt-1 divide-y divide-slate-100 text-sm">
          {poolTopics.map((t) => {
            const a = byTopic.get(t.id) ?? { attempts: 0, correct: 0 }
            const r = rate(a)
            const firstRate = rate(byTopicFirst.get(t.id) ?? { attempts: 0, correct: 0 })
            const m = mastery.get(t.id)
            const c = coverage.get(t.id) ?? { solved: 0, total: 0 }
            return (
              <li key={t.id} className="py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span>{t.name}</span>
                  <span className="shrink-0">
                    <b className={r !== null && r < 0.7 ? 'text-rose-700' : ''}>{percent(r)}</b>
                    <span className="ml-2 text-xs text-slate-500">
                      {a.correct}/{a.attempts}回・初見 {percent(firstRate)}
                    </span>
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-2">
                  {m && <MasteryBar mastery={m} className="flex-1" />}
                  <span className={`w-24 shrink-0 text-right text-xs tabular-nums ${c.solved === c.total ? 'text-emerald-700' : 'text-slate-500'}`}>
                    解いた {c.solved}/{c.total}問
                  </span>
                </div>
              </li>
            )
          })}
        </ul>
      </section>

      <ReviewBoxSection units={units} cards={data.cards} today={today} />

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
            <p className="mt-2 text-xs text-slate-500">下の「AI に読ませる記録」を Claude に渡すと、印の付いた問題をまとめて見直せます。</p>
          </>
        )}
      </section>

      {/* Gist 同期（★ 本公開で外す。docs/plan.md 6章50） */}
      <GistSyncPanel />

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">記録の書き出し・読み込み</h2>
        <p className="mt-1 text-sm text-slate-500">
          記録はこの端末の中に保存されます（上の同期をつないでいれば、Gist にも置きます）。スマホとPCで記録を移すとき、バックアップを取るときに使います。読み込んでも、この端末の記録は消えません。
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
          解答の記録 {data.attempts.length}件 ／ 解いた問題 {unitPool(allQuestions, sisterUnits).filter((q) => data.cards.has(q.id)).length}問
        </p>
        <p className="mt-1 text-xs text-slate-500">
          最後に書き出した日：
          {lastExportDay ? `${Number(lastExportDay.slice(5, 7))}月${Number(lastExportDay.slice(8, 10))}日` : 'まだ書き出していません'}
          （ときどき書き出しておくと、端末をなくしたり記録が消えたりしても戻せます）
        </p>
      </section>

      <AiReportPanel data={data} pool={pool} today={today} />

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
        {/* ホームの「778問」は姉妹問題の組を1問と数えた数。ここは問題データの数そのまま */}
        <p className="mt-1 text-xs text-slate-500">
          版：{__BUILD_STAMP__}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          収録問題：出題可能 {allQuestions.filter((q) => q.status === 'verified').length}問 ／ 検証待ち {allQuestions.filter((q) => q.status === 'draft').length}問 ／ 論点 {topics.length}（姉妹問題の組を1問と数えると {unitPool(playable(allQuestions, false), sisterUnits).length}問）
        </p>
        <KeypadMissLog />
      </section>
    </div>
  )
}

/**
 * スマホの金額のキーで、押したのに打たなかった押しの一覧（不具合の調べ用。docs/plan.md 6章79）。
 * iPhone の実機でしか起きない取りこぼしの理由を、本人の端末で見る
 */
function KeypadMissLog() {
  const [misses, setMisses] = useState(() => loadKeypadMisses().reverse())
  const time = (at: number) => {
    const d = new Date(at)
    const two = (n: number) => String(n).padStart(2, '0')
    return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${two(d.getMinutes())}:${two(d.getSeconds())}`
  }
  return (
    <details className="mt-2 text-xs text-slate-600">
      <summary className="flex min-h-11 cursor-pointer items-center">金額のキーで、押したのに打たなかった押し（{misses.length}件）</summary>
      <p className="mb-1 text-slate-500">
        この端末の、新しいものから{KEYPAD_MISS_LIMIT}件まで。キーを押したのに入らなかったときに、ここを見ると理由が分かります（不具合の調べ用）。
      </p>
      {misses.length === 0 ? (
        <p>まだありません。</p>
      ) : (
        <>
          <ul className="space-y-1">
            {misses.map((m, i) => (
              <li key={`${m.at}-${i}`} className="tabular-nums">
                {time(m.at)}　{describeKeypadMiss(m)}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => {
              clearKeypadMisses()
              setMisses([])
            }}
            className="mt-2 h-11 rounded-lg border border-slate-300 px-3 text-sm"
          >
            一覧を消す
          </button>
        </>
      )}
    </details>
  )
}
