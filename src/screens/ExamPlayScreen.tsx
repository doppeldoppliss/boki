// 模試・大問まるごとを解く画面（docs/plan.md 6章28）。
// 説明 → 解く（資料と答案、時計、提出） → 結果（点・判定・見直し・苦手論点の練習） の順に進む。
// /exam/play?kind=mock|drill&id=… で始め、/exam/play?uid=… で途中の続きや過去の結果を開く。
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { OPEN_INPUT_SELECTOR, usesKeyboard } from '../components/device'
import { SetAnswer, SetExplanation } from '../components/exam/SetAnswer'
import { SetMaterials } from '../components/exam/SetMaterials'
import { allQuestions, mockById, setById, sisterUnits, topicById } from '../data'
import { nextAttemptNo, unfinishedAttempt } from '../domain/examFlow'
import { PASS_LINE, VERDICT_LABEL, firstUnanswered, inputIssues, missedByTopic, partName, partPoints, scoreMock, scoreSet } from '../domain/examScore'
import type { SetScore, Verdict } from '../domain/examScore'
import { EXAM_PARTS } from '../domain/examPart'
import { MOCK_MINUTES, elapsedOf, formatClock, formatMinutes, pauseTimer, remainingOf, resumeTimer, stopTimer } from '../domain/examTimer'
import type { TimerState } from '../domain/examTimer'
import type { ExamAttempt } from '../domain/records'
import type { QuestionResponse } from '../domain/scoring'
import { beginEndless, playable } from '../domain/session'
import type { ExamSet } from '../domain/types'
import { loadStudyData } from '../hooks/useStudyData'
import { repo } from '../storage'
import { SYNCED_EVENT } from '../storage/gistSync'
import { closeLayer, isTopLayer, openLayer } from '../components/keyLayers'
import { afterSettling, settleActiveFormula } from '../components/settleFormula'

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

/** 大問の時間配分の目安（分） */
function targetMinutesOf(set: ExamSet): number {
  return EXAM_PARTS.find((p) => p.id === set.part)?.targetMinutes ?? 0
}

/** 答案の欄（data-unit）へ移って、最初の入力欄にフォーカスする */
function focusUnit(unit: string): void {
  const el = document.querySelector<HTMLElement>(`[data-unit="${CSS.escape(unit)}"]`)
  if (!el) return
  el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  el.querySelector<HTMLElement>(`${OPEN_INPUT_SELECTOR}, button:not([disabled])`)?.focus({ preventScroll: true })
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
      // 説明の画面を開いているあいだに、もう一方の端末で提出した記録が同期で入ることがあるので、何回目かを数え直す（docs/plan.md 6章90）
      const latest = await repo.getExamAttempts()
      const submitted = unfinished !== null && latest.some((a) => a.uid === unfinished.uid && a.finishedAt !== undefined)
      const attempt: ExamAttempt = {
        uid: crypto.randomUUID(),
        kind: target.kind,
        targetId: target.id,
        revs: Object.fromEntries(target.sets.map((s) => [s.id, s.meta.rev])),
        attemptNo: submitted ? nextAttemptNo(latest, target.kind, target.id) : attemptNo,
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
    /**
     * 続きから解く。説明の画面を開いたときの記録ではなく、いま保存してある記録から始める。
     * 開いているあいだに、もう一方の端末で進めた答え・提出した結果が同期で入ると、古い答えで上書きしていた（2026-12-22。docs/plan.md 6章90）
     */
    const resume = async () => {
      if (!unfinished) return
      const latest = (await repo.getExamAttempts().catch(() => [])).find((a) => a.uid === unfinished.uid) ?? unfinished
      setView({ phase: latest.finishedAt ? 'result' : 'playing', target, attempt: latest })
    }
    return (
      <Intro
        target={target}
        attemptNo={unfinished?.attemptNo ?? attemptNo}
        unfinished={unfinished}
        onStart={start}
        onResume={() => void resume()}
      />
    )
  }
  if (view.phase === 'playing') {
    return (
      <Runner
        key={`${view.attempt.uid}:${view.attempt.updatedAt}`}
        target={view.target}
        initial={view.attempt}
        onReplace={(attempt) => setView({ phase: 'playing', target: view.target, attempt })}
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
          <li>
            本番は、画面の電卓もスマホの電卓も使えません。<b>手元の電卓（四則演算のもの）</b>と、<b>A4の白紙2枚・ペン</b>を用意して、
            下書きは紙に書きましょう（本番は問題の画面に書き込めず、会場で配られる白紙2枚に書きます）。
          </li>
          <li>答えは自動で保存します。途中でやめても、続きから解けます。</li>
        </ul>
      </section>
      <div className="space-y-2">
        {unfinished && (
          <button
            type="button"
            onClick={onResume}
            // Enter ですぐ始められるように（PCでキーボードだけで解く。docs/plan.md 6章53）
            autoFocus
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
          autoFocus={!unfinished}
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

function Modal({ children, label, onClose }: { children: ReactNode; label: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    // 開いたら中にフォーカスを移し（キーボード・読み上げで操作できるように）、Esc で閉じる
    const before = document.activeElement as HTMLElement | null
    ;(ref.current?.querySelector<HTMLElement>('[data-autofocus]') ?? ref.current?.querySelector<HTMLElement>('button'))?.focus()
    // ダイアログが2つ重なったとき（確認の途中で制限時間になったとき）は、手前の1つだけを Esc で閉じる
    const layer = openLayer()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !isTopLayer(layer)) return
      e.preventDefault()
      e.stopPropagation()
      close.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      closeLayer(layer)
      before?.focus?.({ preventScroll: true })
    }
  }, [])
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={label}>
      <div ref={ref} className="max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto rounded-2xl bg-white p-4 shadow-lg">
        {children}
      </div>
    </div>
  )
}

/** 入力した欄の数／欄の数 */
function progressOf(set: ExamSet, responses: Responses): { answered: number; units: number } {
  const score = scoreSet(set, responses)
  return { answered: score.answered, units: score.units.length }
}

function Runner({
  target,
  initial,
  onFinish,
  onReplace,
}: {
  target: Target
  initial: ExamAttempt
  onFinish: (a: ExamAttempt) => void
  /** まだ何も入れないうちに、もう一方の端末で進めた記録が同期で入った（その記録から解き直す） */
  onReplace: (a: ExamAttempt) => void
}) {
  const navigate = useNavigate()
  const [responses, setResponses] = useState<Responses>(initial.responses)
  const [atLimit, setAtLimit] = useState<Responses | undefined>(initial.atLimit)
  const [partIndex, setPartIndex] = useState(0)
  const [tab, setTab] = useState<'materials' | 'answer'>('materials')
  const [now, setNow] = useState(() => Date.now())
  const [confirming, setConfirming] = useState(false)
  const [limitNotice, setLimitNotice] = useState(false)
  // スマホの答案タブで、資料を上に重ねて開く
  const [materialsOpen, setMaterialsOpen] = useState(false)
  // 大問ごとの時間：いまの大問を開いてからの時間を、切り替えたときに足し込む
  const partMs = useRef<Record<string, number>>({ ...(initial.partMs ?? {}) })
  const partStart = useRef(initial.elapsedMs)
  // 上に固定した帯の高さ（PCの資料欄をその下に固定するため）
  const bar = useRef<HTMLDivElement>(null)
  const [barHeight, setBarHeight] = useState(0)
  useLayoutEffect(() => {
    const el = bar.current
    if (!el) return
    const measure = () => setBarHeight(el.getBoundingClientRect().bottom)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // PCでは、はじめに（大問を切り替えたときも）最初の答えの欄にカーソルを置く。置かないと、Tab で「中断」「提出」を通らないと
  // 答えの欄に届かない（2026-12-09 実際に触った点検で見つけた）。スマホではキーボードが出るので置かない
  useEffect(() => {
    if (!usesKeyboard()) return
    const t = window.setTimeout(() => {
      document
        .querySelector<HTMLElement>('[data-unit]')
        ?.querySelector<HTMLElement>(`${OPEN_INPUT_SELECTOR}, button:not([disabled])`)
        ?.focus({ preventScroll: true })
    }, 0)
    return () => window.clearTimeout(t)
  }, [partIndex])

  const timer = useRef<TimerState>({ elapsedMs: initial.elapsedMs, runningSince: null, pauses: initial.pauses })
  const responsesRef = useRef(responses)
  const atLimitRef = useRef(atLimit)
  const finished = useRef(false)
  responsesRef.current = responses
  atLimitRef.current = atLimit

  const partIndexRef = useRef(0)
  /** いまの大問の時間も足した、大問ごとの時間 */
  const currentPartMs = useCallback((elapsed: number): Record<string, number> => {
    const id = target.sets[partIndexRef.current]?.id
    const result = { ...partMs.current }
    if (id) result[id] = Math.round((result[id] ?? 0) + Math.max(0, elapsed - partStart.current))
    return result
  }, [target])
  /** この画面で答えを変えたか */
  const touched = useCallback(() => responsesRef.current !== initial.responses || atLimitRef.current !== initial.atLimit, [initial])
  const snapshot = useCallback(
    (extra: Partial<ExamAttempt> = {}): ExamAttempt => {
      const t = timer.current
      const elapsed = Math.round(elapsedOf(t, Date.now()))
      const base: ExamAttempt = {
        ...initial,
        responses: responsesRef.current,
        elapsedMs: elapsed,
        pauses: t.pauses,
        // 答えを変えるまでは、保存した日時を変えない（開いただけの古い記録が、もう一方の端末で進めた答えより「新しい」ことにならないように。
        // 2026-12-22。docs/plan.md 6章90）
        updatedAt: touched() || extra.finishedAt !== undefined ? new Date().toISOString() : initial.updatedAt,
        partMs: currentPartMs(elapsed),
        ...extra,
      }
      if (atLimitRef.current) base.atLimit = atLimitRef.current
      return base
    },
    [initial, currentPartMs, touched],
  )
  // 保存に失敗したら知らせる（答えが残らないまま解き進めないように）
  const [saveError, setSaveError] = useState(false)
  const persist = useCallback(async (): Promise<void> => {
    if (finished.current) return
    const attempt = snapshot()
    try {
      if (!touched()) {
        // 時計だけが進んだ記録は、そのあいだに同期で入った新しい記録・もう一方の端末で消した記録には重ねない
        const stored = (await repo.getExamAttempts()).find((a) => a.uid === attempt.uid)
        if (!stored || stored.updatedAt > attempt.updatedAt) return
      }
      await repo.saveExamAttempt(attempt)
      setSaveError(false)
    } catch {
      setSaveError(true)
    }
  }, [snapshot, touched])

  // 解いている最中に、もう一方の端末の記録が同期で入ったとき：提出していたら結果へ。まだ何も入れていなければ、進んでいるほうから続ける
  const onSynced = useRef(async () => {})
  onSynced.current = async () => {
    const stored = (await repo.getExamAttempts().catch(() => [])).find((a) => a.uid === initial.uid)
    if (!stored || finished.current) return
    if (stored.finishedAt !== undefined) {
      finished.current = true
      onFinish(stored)
    } else if (!touched() && stored.updatedAt > initial.updatedAt) {
      finished.current = true
      onReplace(stored)
    }
  }
  useEffect(() => {
    const listener = () => void onSynced.current()
    window.addEventListener(SYNCED_EVENT, listener)
    return () => window.removeEventListener(SYNCED_EVENT, listener)
  }, [])

  // 時計：画面が見えているあいだだけ進める。隠れたら止めて（中断に数える）すぐ保存する
  useEffect(() => {
    if (document.visibilityState === 'visible') timer.current = resumeTimer(timer.current, Date.now())
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        timer.current = pauseTimer(timer.current, Date.now())
        void persist()
      } else {
        timer.current = resumeTimer(timer.current, Date.now())
      }
    }
    const onPageHide = () => void persist()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    const tick = window.setInterval(() => setNow(Date.now()), 1000)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      window.clearInterval(tick)
      timer.current = stopTimer(timer.current, Date.now())
      void persist()
    }
  }, [persist])

  // 入力は0.5秒ごとにまとめて保存する
  useEffect(() => {
    if (!touched()) return
    const t = window.setTimeout(() => void persist(), 500)
    return () => window.clearTimeout(t)
  }, [responses, persist, touched])

  // 制限時間になったら、その時点の答えを残す（点はこの答えで出す）
  const remaining = target.minutes !== null ? remainingOf(timer.current, now, target.minutes) : null
  useEffect(() => {
    if (remaining === 0 && atLimitRef.current === undefined) {
      // 打ちかけの式があれば、答えにしてから残す（式になる前の数で点を出さないように。docs/plan.md 6章60）
      atLimitRef.current = responsesRef.current
      const take = () => {
        atLimitRef.current = responsesRef.current
        setAtLimit(responsesRef.current)
        setLimitNotice(true)
        void persist()
      }
      if (settleActiveFormula() === 'committed') window.setTimeout(take, 0)
      else take()
    }
  }, [remaining, persist])

  // 資料と答案のタブ・大問ごとに、スクロールの位置を覚えておく
  const scrolls = useRef(new Map<string, number>())
  const scrollKey = `${partIndex}:${tab}`
  const changeView = (nextPart: number, nextTab: 'materials' | 'answer') => {
    // 欄から離れる（打ちかけの式は答えになる。スマホの金額のキーが、見えない欄に打ち続けないように）
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
    scrolls.current.set(scrollKey, window.scrollY)
    if (nextPart !== partIndexRef.current) {
      // 大問を切り替えたら、それまでの大問の時間を足し込む
      const elapsed = elapsedOf(timer.current, Date.now())
      partMs.current = currentPartMs(elapsed)
      partStart.current = elapsed
      partIndexRef.current = nextPart
    }
    setPartIndex(nextPart)
    setTab(nextTab)
  }
  /** 提出前の確認から、その欄へ移る */
  const jumpTo = (nextPart: number, unit: string) => {
    setConfirming(false)
    changeView(nextPart, 'answer')
    window.setTimeout(() => focusUnit(unit), 80)
  }
  useLayoutEffect(() => {
    window.scrollTo(0, scrolls.current.get(scrollKey) ?? 0)
  }, [scrollKey])

  const set = target.sets[partIndex] as ExamSet
  // 重ねて開いた資料の、前に見ていた位置（大問ごと）。開くたびに先頭へ戻ると、長い資料で同じ所を探し直すことになる
  // （2026-12-12。docs/plan.md 6章63）
  const materialsScroll = useRef(new Map<string, number>())
  const materialsBox = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (materialsOpen && materialsBox.current) materialsBox.current.scrollTop = materialsScroll.current.get(set.id) ?? 0
  }, [materialsOpen, set.id])
  const progress = target.sets.map((s) => progressOf(s, responses))
  const current = progress[partIndex] ?? { answered: 0, units: 0 }
  const elapsed = elapsedOf(timer.current, now)
  const overtime = target.minutes !== null && remaining === 0 ? elapsed - target.minutes * 60_000 : 0

  // 提出の保存中は、ボタンを押せなくする（二度押しで同じ記録を2回保存しないように）
  const [submitting, setSubmitting] = useState(false)
  const submit = async () => {
    if (submitting) return
    setSubmitting(true)
    timer.current = stopTimer(timer.current, Date.now())
    const attempt = snapshot({ finishedAt: new Date().toISOString() })
    finished.current = true
    try {
      await repo.saveExamAttempt(attempt)
      onFinish(attempt)
    } catch {
      // 保存できなかったら、解いている途中に戻す（時計も再び進める）
      finished.current = false
      timer.current = resumeTimer(timer.current, Date.now())
      setSaveError(true)
      setConfirming(false)
      setLimitNotice(false)
      setSubmitting(false)
    }
  }

  const leave = () => {
    timer.current = pauseTimer(timer.current, Date.now())
    // 保存し終えてから移る（新しい版が届いていると、移ったとたんに読み込み直すので、直前の答えが落ちないように）
    void persist().then(() => navigate('/exam'))
  }

  /** 提出前の確認に出す、大問ごとの未入力の欄と、入れ忘れらしい所 */
  const checks = target.sets.map((s, i) => {
    const score = scoreSet(s, responses)
    const first = firstUnanswered(score)
    return {
      index: i,
      name: partName(s.part),
      left: score.units.length - score.answered,
      first: first ? `${first.questionId}#${first.index}` : null,
      issues: inputIssues(s, responses),
    }
  })
  const needsCheck = checks.filter((c) => c.left > 0 || c.issues.length > 0)

  // 模試：残り30分・10分になったら、一度だけ短く知らせる
  const [timeNotice, setTimeNotice] = useState<string | null>(null)
  const noticed = useRef(new Set<number>())
  useEffect(() => {
    if (remaining === null) return
    for (const mins of [30, 10]) {
      if (remaining <= mins * 60_000 && remaining > (mins - 1) * 60_000 && !noticed.current.has(mins)) {
        noticed.current.add(mins)
        setTimeNotice(`残り${mins}分です`)
      }
    }
  }, [remaining])
  useEffect(() => {
    if (!timeNotice) return
    const t = window.setTimeout(() => setTimeNotice(null), 5000)
    return () => window.clearTimeout(t)
  }, [timeNotice])
  // 大問まるごと：目安の時間（模試の配分の目安と同じ）を超えたら色を変える
  const target1 = target.minutes === null ? targetMinutesOf(set) : null
  const overTarget = target1 !== null && elapsed > target1 * 60_000

  return (
    <div style={{ '--exam-bar': `${barHeight}px` } as React.CSSProperties}>
      <div
        ref={bar}
        className="sticky top-[env(safe-area-inset-top)] z-20 -mx-4 -mt-4 border-b border-slate-200 bg-white/95 px-4 pb-2 pt-2 backdrop-blur"
      >
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => afterSettling(leave)} className="h-10 shrink-0 rounded-lg px-2 text-sm text-slate-600 underline">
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
              <span className={`text-lg font-bold tabular-nums ${overTarget ? 'text-rose-700' : ''}`}>
                {formatClock(elapsed)}
                {target1 !== null && target1 > 0 && <span className="ml-1 text-xs font-normal text-slate-500">／目安{target1}分</span>}
              </span>
            )}
          </div>
          <button
            type="button"
            // 打ちかけの式は、答えにしてから確認を開く（docs/plan.md 6章60）
            onClick={() => afterSettling(() => setConfirming(true))}
            className="h-10 shrink-0 rounded-lg bg-brand-700 px-4 font-bold text-white"
          >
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
                  title={`目安${targetMinutesOf(s)}分`}
                  className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs leading-tight ${active ? 'bg-brand-700 font-bold text-white' : 'bg-slate-100 text-slate-700'}`}
                >
                  {partName(s.part)}
                  <span className={`ml-1 tabular-nums lg:ml-0 lg:block ${active ? 'text-white/80' : p.answered === p.units ? 'text-emerald-700' : 'text-slate-500'}`}>
                    {p.answered}/{p.units}
                    <span className="hidden lg:inline">・目安{targetMinutesOf(s)}分</span>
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
        {timeNotice && (
          <p className="mt-2 rounded-lg bg-amber-100 px-3 py-1.5 text-center text-sm font-bold text-amber-900" role="status">
            {timeNotice}
          </p>
        )}
        {saveError && (
          <p className="mt-2 rounded-lg bg-rose-100 px-3 py-1.5 text-center text-sm font-bold text-rose-800" role="alert">
            答えを保存できませんでした。この画面を閉じると、最後に保存したところまでしか残りません。
          </p>
        )}
      </div>

      {/* PC：画面の下の余白（下のタブ用の pb-28）を、この2列の中に入れる（-mb-24 と答案の pb-24）。
          入れないと、答案を一番下までスクロールしたとき、左の資料の枠（sticky）が押し上げられて上が見出しの裏に入る（docs/plan.md 6章47） */}
      <div className="mt-4 lg:-mb-24 lg:grid lg:grid-cols-2 lg:gap-6">
        <section
          key={set.id}
          className={`${tab === 'materials' ? '' : 'hidden'} lg:sticky lg:top-[calc(var(--exam-bar)+1rem)] lg:block lg:max-h-[calc(100dvh-var(--exam-bar)-2rem)] lg:overflow-y-auto lg:pr-2`}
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
        <section className={`${tab === 'answer' ? '' : 'hidden'} lg:block lg:pb-24`} aria-label="答案">
          <SetAnswer
            // 大問を切り替えたら欄を作り直す（打ちかけの式が別の大問の同じ位置の欄に持ち越されないように）
            key={set.id}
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

      {/* スマホの答案タブ：資料を見るたびにタブを行き来しなくてよいよう、資料を上に重ねて開くボタン */}
      {tab === 'answer' && !materialsOpen && (
        <button
          type="button"
          onClick={() => {
            // スマホの金額のキーを出していたら閉じる（資料の上に重ならないように。docs/plan.md 6章59）
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
            setMaterialsOpen(true)
          }}
          // 金額のキーが出ているあいだは出さない（打っている欄の上に重なるため。資料は上の「資料」タブでも見られる。data-keypad-open は AmountKeypad が付ける）
          className="fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-20 h-12 [:root[data-keypad-open]_&]:hidden rounded-full bg-brand-700 px-5 font-bold text-white shadow-lg lg:hidden"
        >
          資料を見る
        </button>
      )}
      {materialsOpen && (
        <div className="fixed inset-0 z-30 flex flex-col bg-white lg:hidden" role="dialog" aria-modal="true" aria-label="資料">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-2">
            <p className="font-bold text-brand-800">
              {partName(set.part)}の資料
            </p>
            <button
              type="button"
              onClick={() => {
                // 送っている途中で閉じても、その時点の位置を覚える（送りの知らせは少し遅れて届くことがある）
                if (materialsBox.current) materialsScroll.current.set(set.id, materialsBox.current.scrollTop)
                setMaterialsOpen(false)
              }}
              className="h-10 rounded-lg bg-brand-700 px-4 font-bold text-white"
            >
              答案にもどる
            </button>
          </div>
          <div
            ref={materialsBox}
            onScroll={(e) => materialsScroll.current.set(set.id, e.currentTarget.scrollTop)}
            className="flex-1 overflow-y-auto px-4 py-3 pb-[calc(1rem+env(safe-area-inset-bottom))]"
          >
            <SetMaterials set={set} />
          </div>
        </div>
      )}

      {confirming && (
        <Modal label="提出の確認" onClose={() => setConfirming(false)}>
          <p className="font-bold">提出して採点しますか？</p>
          {needsCheck.length > 0 ? (
            <div className="space-y-2 text-sm text-slate-700">
              <p>入力していない欄・入れ忘れらしい所があります。</p>
              <ul className="space-y-2">
                {needsCheck.map((c) => (
                  <li key={c.index} className="rounded-lg bg-slate-50 p-2">
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 font-bold">
                        {c.name}
                        {c.left > 0 && <span className="ml-1 font-normal">未入力 {c.left}欄</span>}
                      </span>
                      {(c.first ?? c.issues[0]) && (
                        <button
                          type="button"
                          onClick={() => jumpTo(c.index, c.first ?? `${c.issues[0]?.questionId}#${c.issues[0]?.index}`)}
                          className="h-9 shrink-0 rounded-lg border border-brand-700 px-3 text-xs font-bold text-brand-700"
                        >
                          この欄へ
                        </button>
                      )}
                    </div>
                    {c.issues.length > 0 && (
                      <ul className="mt-1 space-y-1">
                        {c.issues.map((issue, k) => (
                          <li key={k} className="flex items-center gap-2 text-amber-900">
                            <span className="min-w-0 flex-1">入れ忘れ？ {issue.text}</span>
                            <button
                              type="button"
                              onClick={() => jumpTo(c.index, `${issue.questionId}#${issue.index}`)}
                              className="h-8 shrink-0 px-1 text-xs font-bold text-brand-700 underline"
                            >
                              移る
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-sm text-slate-700">すべての欄に入力しました。</p>
          )}
          {atLimit && <p className="text-sm text-slate-700">点は、制限時間になったときの答えで出します。</p>}
          <div className="flex gap-2">
            <button type="button" data-autofocus onClick={() => setConfirming(false)} className="flex-1 rounded-lg border border-slate-300 py-3">
              もどる
            </button>
            <button type="button" onClick={() => void submit()} disabled={submitting} className="flex-1 rounded-lg bg-brand-700 py-3 font-bold text-white disabled:bg-slate-300">
              提出する
            </button>
          </div>
        </Modal>
      )}
      {limitNotice && (
        <Modal label="制限時間" onClose={() => setLimitNotice(false)}>
          <p className="font-bold">{target.minutes}分になりました</p>
          <p className="text-sm leading-relaxed text-slate-700">
            点は、いまの答えで出します。続けて解くこともできますが、時間外に直した答えは点に入りません。
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setLimitNotice(false)} className="flex-1 rounded-lg border border-slate-300 py-3">
              時間外で続ける
            </button>
            <button type="button" onClick={() => void submit()} disabled={submitting} className="flex-1 rounded-lg bg-brand-700 py-3 font-bold text-white disabled:bg-slate-300">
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

  /** 落とした欄の一覧（大問・欄の名前）。押すとその大問を開いて、その欄へ移る */
  const lost = target.sets.flatMap((s, i) => {
    const score = scores[i] as SetScore
    const blanks = new Map<string, string>()
    for (const row of s.sheet?.rows ?? []) if ('blank' in row) blanks.set(row.blank, row.label)
    return score.units
      .filter((u) => !u.correct)
      .map((u) => {
        const q = s.questions.find((x) => x.id === u.questionId)
        const unit = `${u.questionId}#${u.index}`
        const label =
          blanks.get(unit) ??
          (q?.type === 'numeric' ? q.answer.values[u.index]?.label : (q?.question.split(/\n/)[0] ?? '').slice(0, 16)) ??
          unit
        return { setId: s.id, part: partName(s.part), unit, label, answered: u.answered }
      })
  })
  const jumpToLost = (setId: string, unit: string) => {
    setOpen(setId)
    window.setTimeout(() => focusUnit(unit), 80)
  }

  const practice = async (topicId: string) => {
    const data = await loadStudyData()
    const pool = playable(allQuestions, data.settings.includeDraft)
    const next = beginEndless({ pool, cards: data.cards, attempts: data.attempts, units: sisterUnits }, { topics: [topicId], excludeRevised: data.settings.lastSetup?.excludeRevised ?? false }, new Date())
    if (!next) {
      setPracticeError('この論点の一問一答は、いまはありません。')
      return
    }
    await repo.saveSession(next)
    navigate('/play')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 lg:max-w-none">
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
        {attempt.usedCalculator && (
          <p className="mt-1 text-sm text-amber-800">画面の電卓を使いました。本番では使えないので、次は手元の電卓で解いてみましょう。</p>
        )}
        {attempt.partMs && target.sets.length > 1 && (
          <div className="mt-3">
            <p className="text-xs font-bold text-slate-500">大問ごとの時間（目安との比べ）</p>
            <ul className="mt-1 grid grid-cols-2 gap-x-4 gap-y-0.5 text-sm tabular-nums sm:grid-cols-3">
              {target.sets.map((s) => {
                const ms = attempt.partMs?.[s.id] ?? 0
                const goal = targetMinutesOf(s)
                return (
                  <li key={s.id} className={ms > goal * 60_000 ? 'text-rose-700' : 'text-slate-700'}>
                    {partName(s.part)} {formatMinutes(ms)}
                    <span className="text-xs text-slate-500">／目安{goal}分</span>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
        {revised && <p className="mt-1 text-sm text-amber-700">解いたあとに問題が直されました。いまの問題で採点しています。</p>}
      </section>

      {lost.length > 0 && (
        <section className="rounded-xl bg-white p-4 shadow-sm">
          <h3 className="font-bold">落とした欄（{lost.length}欄）</h3>
          <p className="text-xs text-slate-500">押すと、その欄の答えと正解・解説に移ります。</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {lost.map((l) => (
              <li key={`${l.setId}-${l.unit}`}>
                <button
                  type="button"
                  onClick={() => jumpToLost(l.setId, l.unit)}
                  className="rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-left text-xs text-rose-900"
                >
                  <span className="font-bold">{l.part}</span> {l.label}
                  {!l.answered && <span className="ml-1 text-rose-700">（未入力）</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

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
                // PC（lg）では、解く画面と同じく左に資料、右に答案と解説を並べる
                <div className="border-t border-slate-100 p-4 lg:grid lg:grid-cols-2 lg:gap-6">
                  <details className="rounded-lg bg-slate-50 p-3 lg:hidden">
                    <summary className="cursor-pointer font-bold text-brand-800">資料を見る</summary>
                    <div className="mt-3">
                      <SetMaterials set={s} />
                    </div>
                  </details>
                  <div className="hidden lg:sticky lg:top-4 lg:block lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:pr-2">
                    <p className="mb-2 text-sm font-bold text-brand-800">資料</p>
                    <SetMaterials set={s} />
                  </div>
                  <div className="mt-4 space-y-4 lg:mt-0">
                    <p className="text-xs text-slate-500">○＝正解の欄。まちがえた欄の下に正解と「解説を見る」があります。</p>
                    <SetAnswer set={s} responses={scored} attemptUid={attempt.uid} onChange={() => {}} review />
                    <SetExplanation set={s} />
                  </div>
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

