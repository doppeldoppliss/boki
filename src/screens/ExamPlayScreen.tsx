// 模試・大問まるごとを解く画面（docs/plan.md 6章28）。
// 説明 → 解く（資料と答案、時計、提出） → 結果（点・判定・見直し・苦手論点の練習） の順に進む。
// /exam/play?kind=mock|drill&id=… で始め、/exam/play?uid=… で途中の続きや過去の結果を開く。
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { CalculatorButton } from '../components/Calculator'
import { SetAnswer, SetExplanation } from '../components/exam/SetAnswer'
import { SetMaterials } from '../components/exam/SetMaterials'
import { allQuestions, mockById, setById, topicById } from '../data'
import { nextAttemptNo, unfinishedAttempt } from '../domain/examFlow'
import { PASS_LINE, VERDICT_LABEL, missedByTopic, partName, partPoints, scoreMock, scoreSet } from '../domain/examScore'
import type { SetScore, Verdict } from '../domain/examScore'
import { MOCK_MINUTES, elapsedOf, formatClock, formatMinutes, pauseTimer, remainingOf, resumeTimer, stopTimer } from '../domain/examTimer'
import type { TimerState } from '../domain/examTimer'
import type { ExamAttempt } from '../domain/records'
import type { QuestionResponse } from '../domain/scoring'
import { playable, startEndless } from '../domain/session'
import type { ExamSet } from '../domain/types'
import { loadStudyData } from '../hooks/useStudyData'
import { repo } from '../storage'

type Kind = ExamAttempt['kind']
type Responses = Record<string, QuestionResponse>

interface Target {
  kind: Kind
  id: string
  title: string
  sets: ExamSet[]
  /** 制限時間（分）。大問まるごとは null（かかった時間だけ出す） */
  minutes: number | null
}

function targetOf(kind: Kind, id: string): Target | null {
  if (kind === 'mock') {
    const mock = mockById.get(id)
    if (!mock) return null
    const sets = mock.sets.map((s) => setById.get(s))
    if (sets.some((s) => s === undefined)) return null
    return { kind, id, title: mock.title, sets: sets as ExamSet[], minutes: mock.minutes || MOCK_MINUTES }
  }
  const set = setById.get(id)
  if (!set) return null
  return { kind, id, title: set.title, sets: [set], minutes: null }
}

function playUrl(kind: Kind, id: string): string {
  return `/exam/play?kind=${kind}&id=${encodeURIComponent(id)}`
}

type View =
  | { phase: 'loading' }
  | { phase: 'missing' }
  | { phase: 'intro'; target: Target; unfinished: ExamAttempt | null; attemptNo: number }
  | { phase: 'playing'; target: Target; attempt: ExamAttempt }
  | { phase: 'result'; target: Target; attempt: ExamAttempt }

export function ExamPlayScreen() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const uid = params.get('uid')
  const kind = params.get('kind')
  const id = params.get('id')
  const [view, setView] = useState<View>({ phase: 'loading' })

  useEffect(() => {
    let cancelled = false
    setView({ phase: 'loading' })
    repo
      .getExamAttempts()
      .then((attempts) => {
        if (cancelled) return
        if (uid) {
          const attempt = attempts.find((a) => a.uid === uid)
          const target = attempt ? targetOf(attempt.kind, attempt.targetId) : null
          if (!attempt || !target) return setView({ phase: 'missing' })
          if (attempt.finishedAt) return setView({ phase: 'result', target, attempt })
          return setView({ phase: 'intro', target, unfinished: attempt, attemptNo: attempt.attemptNo })
        }
        if ((kind !== 'mock' && kind !== 'drill') || !id) return setView({ phase: 'missing' })
        const target = targetOf(kind, id)
        if (!target) return setView({ phase: 'missing' })
        setView({
          phase: 'intro',
          target,
          unfinished: unfinishedAttempt(attempts, kind, id),
          attemptNo: nextAttemptNo(attempts, kind, id),
        })
      })
      .catch(() => !cancelled && setView({ phase: 'missing' }))
    return () => {
      cancelled = true
    }
  }, [uid, kind, id])

  if (view.phase === 'loading') return <div className="p-4 text-slate-500">読み込み中…</div>
  if (view.phase === 'missing') {
    return (
      <div className="space-y-3 rounded-xl bg-white p-4 shadow-sm">
        <p>この模試・大問は見つかりませんでした。</p>
        <Link to="/exam" className="inline-block font-bold text-brand-700 underline">
          一覧にもどる
        </Link>
      </div>
    )
  }
  if (view.phase === 'intro') {
    const { target, unfinished, attemptNo } = view
    const start = async () => {
      const now = new Date().toISOString()
      const attempt: ExamAttempt = {
        uid: crypto.randomUUID(),
        kind: target.kind,
        targetId: target.id,
        revs: Object.fromEntries(target.sets.map((s) => [s.id, s.meta.rev])),
        attemptNo,
        startedAt: now,
        updatedAt: now,
        elapsedMs: 0,
        pauses: 0,
        responses: {},
      }
      // 前の途中の記録は、新しく始めたら消す（途中の記録は1つだけにする）
      if (unfinished) await repo.removeExamAttempt(unfinished.uid)
      await repo.saveExamAttempt(attempt)
      setView({ phase: 'playing', target, attempt })
    }
    return (
      <Intro
        target={target}
        attemptNo={unfinished?.attemptNo ?? attemptNo}
        unfinished={unfinished}
        onStart={start}
        onResume={() => unfinished && setView({ phase: 'playing', target, attempt: unfinished })}
      />
    )
  }
  if (view.phase === 'playing') {
    return (
      <Runner
        key={view.attempt.uid}
        target={view.target}
        initial={view.attempt}
        onFinish={(attempt) => {
          // 結果は記録のURLで開き直す（「もう一度解く」で ?kind=…&id=… に戻れるように）
          navigate(`/exam/play?uid=${encodeURIComponent(attempt.uid)}`, { replace: true })
          window.scrollTo(0, 0)
        }}
      />
    )
  }
  return <Result target={view.target} attempt={view.attempt} />
}

/* ───────── 説明 ───────── */

function Intro({
  target,
  attemptNo,
  unfinished,
  onStart,
  onResume,
}: {
  target: Target
  attemptNo: number
  unfinished: ExamAttempt | null
  onStart: () => void
  onResume: () => void
}) {
  const [busy, setBusy] = useState(false)
  const mock = target.kind === 'mock'
  const set = target.sets[0]
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <section className="rounded-xl bg-white p-4 shadow-sm">
        <p className="text-sm text-slate-500">{mock ? '模試' : `大問まるごと・${set ? partName(set.part) : ''}`}</p>
        <h2 className="text-lg font-bold">{target.title}</h2>
        {target.sets.some((s) => s.status === 'draft') && (
          <p className="mt-2 rounded bg-rose-50 p-2 text-sm text-rose-800">検証待ちの問題です。正解が誤っている可能性があります。</p>
        )}
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700">
          {mock ? (
            <>
              <li>制限時間は{target.minutes}分、100点満点です。第1問から第5問まで、どの順に解いてもかまいません。</li>
              <li>
                {attemptNo === 1
                  ? 'はじめての1回目です。この点で合否の目安（70点で合格）を出します。'
                  : `${attemptNo}回目です。点は参考として出します（合否の目安は1回目で出します）。`}
              </li>
            </>
          ) : (
            <li>本試験の{set ? `${partName(set.part)}（${partPoints(set.part)}点）の` : ''}大問1つ分です。かかった時間を計ります。</li>
          )}
          <li>時計は、この画面を開いているあいだだけ進みます。ほかのアプリに切り替えると止まり、止めた回数を記録します。</li>
          <li>電卓は、本試験と同じように手元の電卓を使うのがおすすめです（画面の「電卓」も使えます）。</li>
          <li>答えは自動で保存します。途中でやめても、続きから解けます。</li>
        </ul>
      </section>
      <div className="space-y-2">
        {unfinished && (
          <button
            type="button"
            onClick={onResume}
            className="w-full rounded-lg bg-brand-700 py-3 font-bold text-white"
          >
            続きから解く（{formatClock(unfinished.elapsedMs)} 経過）
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (unfinished && !window.confirm('途中の答えを消して、はじめから解きますか？')) return
            setBusy(true)
            onStart()
          }}
          className={`w-full rounded-lg py-3 font-bold ${unfinished ? 'border border-brand-700 text-brand-700' : 'bg-brand-700 text-white'}`}
        >
          {unfinished ? 'はじめから解く' : 'はじめる'}
        </button>
        <Link to="/exam" className="block py-2 text-center text-sm text-slate-600 underline">
          一覧にもどる
        </Link>
      </div>
    </div>
  )
}

/* ───────── 解く ───────── */

function Modal({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center" role="dialog" aria-modal="true">
      <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-4 shadow-lg">{children}</div>
    </div>
  )
}

/** 入力した欄の数／欄の数 */
function progressOf(set: ExamSet, responses: Responses): { answered: number; units: number } {
  const score = scoreSet(set, responses)
  return { answered: score.answered, units: score.units.length }
}

function Runner({ target, initial, onFinish }: { target: Target; initial: ExamAttempt; onFinish: (a: ExamAttempt) => void }) {
  const navigate = useNavigate()
  const [responses, setResponses] = useState<Responses>(initial.responses)
  const [atLimit, setAtLimit] = useState<Responses | undefined>(initial.atLimit)
  const [partIndex, setPartIndex] = useState(0)
  const [tab, setTab] = useState<'materials' | 'answer'>('materials')
  const [now, setNow] = useState(() => Date.now())
  const [confirming, setConfirming] = useState(false)
  const [limitNotice, setLimitNotice] = useState(false)

  const timer = useRef<TimerState>({ elapsedMs: initial.elapsedMs, runningSince: null, pauses: initial.pauses })
  const responsesRef = useRef(responses)
  const atLimitRef = useRef(atLimit)
  const finished = useRef(false)
  responsesRef.current = responses
  atLimitRef.current = atLimit

  const snapshot = useCallback(
    (extra: Partial<ExamAttempt> = {}): ExamAttempt => {
      const t = timer.current
      const base: ExamAttempt = {
        ...initial,
        responses: responsesRef.current,
        elapsedMs: Math.round(elapsedOf(t, Date.now())),
        pauses: t.pauses,
        updatedAt: new Date().toISOString(),
        ...extra,
      }
      if (atLimitRef.current) base.atLimit = atLimitRef.current
      return base
    },
    [initial],
  )
  const persist = useCallback(() => {
    if (finished.current) return
    void repo.saveExamAttempt(snapshot())
  }, [snapshot])

  // 時計：画面が見えているあいだだけ進める。隠れたら止めて（中断に数える）すぐ保存する
  useEffect(() => {
    if (document.visibilityState === 'visible') timer.current = resumeTimer(timer.current, Date.now())
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        timer.current = pauseTimer(timer.current, Date.now())
        persist()
      } else {
        timer.current = resumeTimer(timer.current, Date.now())
      }
    }
    const onPageHide = () => persist()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    const tick = window.setInterval(() => setNow(Date.now()), 1000)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      window.clearInterval(tick)
      timer.current = stopTimer(timer.current, Date.now())
      persist()
    }
  }, [persist])

  // 入力は0.5秒ごとにまとめて保存する
  useEffect(() => {
    const t = window.setTimeout(persist, 500)
    return () => window.clearTimeout(t)
  }, [responses, persist])

  // 制限時間になったら、その時点の答えを残す（点はこの答えで出す）
  const remaining = target.minutes !== null ? remainingOf(timer.current, now, target.minutes) : null
  useEffect(() => {
    if (remaining === 0 && atLimitRef.current === undefined) {
      atLimitRef.current = responsesRef.current
      setAtLimit(responsesRef.current)
      setLimitNotice(true)
      persist()
    }
  }, [remaining, persist])

  // 資料と答案のタブ・大問ごとに、スクロールの位置を覚えておく
  const scrolls = useRef(new Map<string, number>())
  const scrollKey = `${partIndex}:${tab}`
  const changeView = (nextPart: number, nextTab: 'materials' | 'answer') => {
    scrolls.current.set(scrollKey, window.scrollY)
    setPartIndex(nextPart)
    setTab(nextTab)
  }
  useLayoutEffect(() => {
    window.scrollTo(0, scrolls.current.get(scrollKey) ?? 0)
  }, [scrollKey])

  const set = target.sets[partIndex] as ExamSet
  const progress = target.sets.map((s) => progressOf(s, responses))
  const current = progress[partIndex] ?? { answered: 0, units: 0 }
  const elapsed = elapsedOf(timer.current, now)
  const overtime = target.minutes !== null && remaining === 0 ? elapsed - target.minutes * 60_000 : 0

  const submit = async () => {
    timer.current = stopTimer(timer.current, Date.now())
    const attempt = snapshot({ finishedAt: new Date().toISOString() })
    finished.current = true
    await repo.saveExamAttempt(attempt)
    onFinish(attempt)
  }

  const leave = () => {
    timer.current = pauseTimer(timer.current, Date.now())
    persist()
    navigate('/exam')
  }

  const unanswered = progress
    .map((p, i) => ({ name: target.sets[i] ? partName((target.sets[i] as ExamSet).part) : '', left: p.units - p.answered }))
    .filter((p) => p.left > 0)

  return (
    <div>
      <div className="sticky top-[calc(3rem+env(safe-area-inset-top))] z-20 -mx-4 -mt-4 border-b border-slate-200 bg-white/95 px-4 pb-2 pt-2 backdrop-blur">
        <div className="flex items-center gap-2">
          <button type="button" onClick={leave} className="h-10 shrink-0 rounded-lg px-2 text-sm text-slate-600 underline">
            中断
          </button>
          <div className="min-w-0 flex-1 text-center" aria-live="off">
            {target.minutes !== null ? (
              overtime > 0 ? (
                <span className="font-bold tabular-nums text-rose-700">時間外 +{formatClock(overtime)}</span>
              ) : (
                <span className={`text-xl font-bold tabular-nums ${remaining !== null && remaining < 10 * 60_000 ? 'text-rose-700' : ''}`}>
                  残り {formatClock(remaining ?? 0)}
                </span>
              )
            ) : (
              <span className="text-lg font-bold tabular-nums">{formatClock(elapsed)}</span>
            )}
          </div>
          <CalculatorButton />
          <button type="button" onClick={() => setConfirming(true)} className="h-10 shrink-0 rounded-lg bg-brand-700 px-4 font-bold text-white">
            提出
          </button>
        </div>
        {target.sets.length > 1 && (
          <div className="-mx-1 mt-2 flex gap-1 overflow-x-auto px-1">
            {target.sets.map((s, i) => {
              const p = progress[i] ?? { answered: 0, units: 0 }
              const active = i === partIndex
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => changeView(i, tab)}
                  aria-current={active ? 'step' : undefined}
                  className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs leading-tight ${active ? 'bg-brand-700 font-bold text-white' : 'bg-slate-100 text-slate-700'}`}
                >
                  {partName(s.part)}
                  <span className={`block tabular-nums ${active ? 'text-white/80' : p.answered === p.units ? 'text-emerald-700' : 'text-slate-500'}`}>
                    {p.answered}/{p.units}
                  </span>
                </button>
              )
            })}
          </div>
        )}
        <div className="mt-2 flex rounded-lg bg-slate-100 p-1 lg:hidden" role="tablist">
          {(['materials', 'answer'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => changeView(partIndex, t)}
              className={`flex-1 rounded-md py-2 text-sm ${tab === t ? 'bg-white font-bold text-brand-800 shadow-sm' : 'text-slate-600'}`}
            >
              {t === 'materials' ? '資料' : `答案 ${current.answered}/${current.units}`}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 lg:grid lg:grid-cols-2 lg:gap-6">
        <section
          className={`${tab === 'materials' ? '' : 'hidden'} lg:sticky lg:top-28 lg:block lg:max-h-[calc(100dvh-8rem)] lg:overflow-y-auto lg:pr-2`}
          aria-label="資料"
        >
          <p className="mb-2 text-sm font-bold text-brand-800">
            {partName(set.part)}（{partPoints(set.part)}点）
          </p>
          <SetMaterials set={set} />
          <button
            type="button"
            onClick={() => changeView(partIndex, 'answer')}
            className="mt-6 w-full rounded-lg border border-brand-700 py-3 font-bold text-brand-700 lg:hidden"
          >
            答案へ
          </button>
        </section>
        <section className={`${tab === 'answer' ? '' : 'hidden'} lg:block`} aria-label="答案">
          <SetAnswer
            set={set}
            responses={responses}
            attemptUid={initial.uid}
            onChange={(qid, r) => setResponses((prev) => ({ ...prev, [qid]: r }))}
          />
          {partIndex < target.sets.length - 1 && (
            <button
              type="button"
              onClick={() => changeView(partIndex + 1, 'materials')}
              className="mt-6 w-full rounded-lg border border-brand-700 py-3 font-bold text-brand-700"
            >
              {partName((target.sets[partIndex + 1] as ExamSet).part)}へ
            </button>
          )}
        </section>
      </div>

      {confirming && (
        <Modal>
          <p className="font-bold">提出して採点しますか？</p>
          {unanswered.length > 0 ? (
            <p className="text-sm text-slate-700">
              入力していない欄があります：{unanswered.map((u) => `${u.name} ${u.left}欄`).join('、')}
            </p>
          ) : (
            <p className="text-sm text-slate-700">すべての欄に入力しました。</p>
          )}
          {atLimit && <p className="text-sm text-slate-700">点は、制限時間になったときの答えで出します。</p>}
          <div className="flex gap-2">
            <button type="button" onClick={() => setConfirming(false)} className="flex-1 rounded-lg border border-slate-300 py-3">
              もどる
            </button>
            <button type="button" onClick={() => void submit()} className="flex-1 rounded-lg bg-brand-700 py-3 font-bold text-white">
              提出する
            </button>
          </div>
        </Modal>
      )}
      {limitNotice && (
        <Modal>
          <p className="font-bold">{target.minutes}分になりました</p>
          <p className="text-sm leading-relaxed text-slate-700">
            点は、いまの答えで出します。続けて解くこともできますが、時間外に直した答えは点に入りません。
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setLimitNotice(false)} className="flex-1 rounded-lg border border-slate-300 py-3">
              時間外で続ける
            </button>
            <button type="button" onClick={() => void submit()} className="flex-1 rounded-lg bg-brand-700 py-3 font-bold text-white">
              提出する
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

/* ───────── 結果 ───────── */

const VERDICT_STYLE: Record<Verdict, string> = {
  safe: 'bg-emerald-50 text-emerald-800',
  narrow: 'bg-amber-50 text-amber-800',
  short: 'bg-rose-50 text-rose-800',
}

function Result({ target, attempt }: { target: Target; attempt: ExamAttempt }) {
  const navigate = useNavigate()
  const scored = attempt.atLimit ?? attempt.responses
  const scores = useMemo(() => target.sets.map((s) => scoreSet(s, scored)), [target, scored])
  const mockScore = useMemo(() => (target.kind === 'mock' ? scoreMock(target.sets, scored) : null), [target, scored])
  const points = scores.reduce((s, p) => s + p.points, 0)
  const maxPoints = scores.reduce((s, p) => s + p.maxPoints, 0)
  const [open, setOpen] = useState<string | null>(target.sets.length === 1 ? (target.sets[0] as ExamSet).id : null)
  const missed = missedByTopic(target.sets, scores)
  const revised = target.sets.some((s) => attempt.revs[s.id] !== undefined && attempt.revs[s.id] !== s.meta.rev)
  const [practiceError, setPracticeError] = useState<string | null>(null)

  const practice = async (topicId: string) => {
    const data = await loadStudyData()
    const pool = playable(allQuestions, data.settings.includeDraft)
    const next = startEndless(pool, data.cards, { topics: [topicId], excludeRevised: data.settings.lastSetup?.excludeRevised ?? false }, new Date())
    if (!next) {
      setPracticeError('この論点の一問一答は、いまはありません。')
      return
    }
    await repo.saveSession(next)
    navigate('/play')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <section className="rounded-xl bg-white p-4 shadow-sm">
        <p className="text-sm text-slate-500">
          {target.kind === 'mock' ? '模試の結果' : `大問まるごと・${partName((target.sets[0] as ExamSet).part)}の結果`}
          {attempt.attemptNo > 1 && `（${attempt.attemptNo}回目）`}
        </p>
        <h2 className="font-bold">{target.title}</h2>
        <p className="mt-2">
          <span className="text-4xl font-bold tabular-nums">{points}</span>
          <span className="text-slate-600"> ／ {maxPoints}点</span>
        </p>
        {mockScore &&
          (attempt.attemptNo === 1 ? (
            <p className={`mt-2 rounded-lg px-3 py-2 font-bold ${VERDICT_STYLE[mockScore.verdict]}`}>{VERDICT_LABEL[mockScore.verdict]}</p>
          ) : (
            <p className="mt-2 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700">
              解き直しの点（参考）です。合否の目安は1回目の点で出します。
            </p>
          ))}
        {!mockScore && (
          <p className="mt-1 text-sm text-slate-600">
            本試験の合格ラインは全体で{PASS_LINE}点。この大問なら {Math.ceil((maxPoints * PASS_LINE) / 100)}点 が目安です
            {points >= Math.ceil((maxPoints * PASS_LINE) / 100) ? '（届いています）' : '（まだ届いていません）'}。
          </p>
        )}
        <p className="mt-2 text-sm text-slate-600">
          かかった時間 {formatMinutes(attempt.elapsedMs)}
          {target.minutes !== null && `（制限${target.minutes}分）`}・途中で止めた回数 {attempt.pauses}回
        </p>
        {attempt.atLimit && <p className="mt-1 text-sm text-slate-600">点は、制限時間になったときの答えで出しています。</p>}
        {revised && <p className="mt-1 text-sm text-amber-700">解いたあとに問題が直されました。いまの問題で採点しています。</p>}
      </section>

      <section className="space-y-2">
        <h3 className="px-1 font-bold">大問ごとの点と見直し</h3>
        {target.sets.map((s, i) => {
          const score = scores[i] as SetScore
          const expanded = open === s.id
          return (
            <div key={s.id} className="rounded-xl bg-white shadow-sm">
              <button
                type="button"
                onClick={() => setOpen(expanded ? null : s.id)}
                aria-expanded={expanded}
                className="flex w-full items-center gap-3 p-4 text-left"
              >
                <span className="w-20 shrink-0 text-sm font-bold">{partName(s.part)}</span>
                <span className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <span
                    className={`block h-full rounded-full ${score.points >= score.maxPoints * 0.7 ? 'bg-emerald-500' : 'bg-rose-400'}`}
                    style={{ width: `${(score.points / score.maxPoints) * 100}%` }}
                  />
                </span>
                <span className="w-16 shrink-0 text-right text-sm tabular-nums">
                  {score.points}／{score.maxPoints}
                </span>
                <span className="w-4 shrink-0 text-slate-400">{expanded ? '▲' : '▼'}</span>
              </button>
              {expanded && (
                <div className="space-y-4 border-t border-slate-100 p-4">
                  <details className="rounded-lg bg-slate-50 p-3">
                    <summary className="cursor-pointer font-bold text-brand-800">資料を見る</summary>
                    <div className="mt-3">
                      <SetMaterials set={s} />
                    </div>
                  </details>
                  <SetAnswer set={s} responses={scored} attemptUid={attempt.uid} onChange={() => {}} review />
                  <SetExplanation set={s} />
                </div>
              )}
            </div>
          )
        })}
      </section>

      {missed.length > 0 && (
        <section className="rounded-xl bg-white p-4 shadow-sm">
          <h3 className="font-bold">落とした論点を一問一答で練習する</h3>
          <ul className="mt-2 divide-y divide-slate-100">
            {missed.slice(0, 6).map((m) => (
              <li key={m.topic} className="flex items-center gap-3 py-2">
                <span className="min-w-0 flex-1 text-sm">
                  {topicById.get(m.topic)?.name ?? m.topic}
                  <span className="ml-1 text-slate-500">（{m.count}欄）</span>
                </span>
                <button
                  type="button"
                  onClick={() => void practice(m.topic)}
                  className="shrink-0 rounded-lg border border-brand-700 px-3 py-2 text-sm font-bold text-brand-700"
                >
                  練習する
                </button>
              </li>
            ))}
          </ul>
          {practiceError && <p className="mt-2 text-sm text-rose-700">{practiceError}</p>}
        </section>
      )}

      <div className="space-y-2">
        <Link to={playUrl(target.kind, target.id)} className="block rounded-lg border border-brand-700 py-3 text-center font-bold text-brand-700">
          もう一度解く
        </Link>
        <Link to="/exam" className="block py-2 text-center text-sm text-slate-600 underline">
          一覧にもどる
        </Link>
      </div>
    </div>
  )
}

