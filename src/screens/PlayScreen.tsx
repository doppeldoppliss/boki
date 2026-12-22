import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { AccountKinds, CorrectAnswer, JournalTable, RevisionBadge } from '../components/AnswerView'
import { releaseKeypadSpace } from '../components/AmountKeypad'
import { OPEN_AMOUNT_SELECTOR, usesKeyboard } from '../components/device'
import { ChoiceInput } from '../components/ChoiceInput'
import { EMPTY_JOURNAL, JournalInput } from '../components/JournalInput'
import { anyLayerOpen, keepFocus } from '../components/keyLayers'
import { NumericInput } from '../components/NumericInput'
import { afterSettling, settleActiveFormula } from '../components/settleFormula'
import { Explanation } from '../components/Explanation'
import { FIELD_NAMES, allQuestions, questionById, sisterUnits, topicById } from '../data'
import { applyAnswer, daysBetween, studyDay } from '../domain/leitner'
import type { CardState } from '../domain/leitner'
import { dailyPace, dayMilestone, firstSolveDay, progressAfter, progressLine } from '../domain/pace'
import type { DayProgress } from '../domain/pace'
import type { Attempt, AttemptResult, SessionState, StudySettings } from '../domain/records'
import { attemptOutcome, hasDuplicatedAccount, hasInput, isSwapped, journalCorrections, markJournal, markNumeric, matchesWhenMerged, submitBlockReason, withoutBlankLines } from '../domain/scoring'
import type { JournalResponse, NumericInput as NumericInputValue, QuestionResponse, ScoreResult } from '../domain/scoring'
import { chooseNext, dueQuestions, lapNumber, matchSetup, missedIds, pickForReview, playable, reviewPool, shuffle, startRetry } from '../domain/session'
import { unitAttempts, unitKey, unitPool } from '../domain/sisters'
import { pastRecordText, summarizeBoxes } from '../domain/stats'
import type { Question } from '../domain/types'
import { loadCards } from '../hooks/useStudyData'
import { repo } from '../storage'

/** 本試験の解答欄に合わせた、片側の行数の上限 */
const MAX_ROWS = 4

interface Outcome {
  result: AttemptResult
  response: QuestionResponse | null
  score: ScoreResult
  card: CardState
  /** この問題を解き終えたあとの出題の状態（保存済み） */
  next: SessionState
  /** この1問で、今日の復習が終わった・今日の目安に届いた */
  milestone: 'review' | 'goal' | null
  /** この問題のこれまでの結果（「この問題は3回目（これまで ×○・前回は2日前）」） */
  past: string
}

/** 今日の分の進み具合を、保存してある記録から数える */
function countProgress(settings: StudySettings, cards: ReadonlyMap<string, CardState>, attempts: readonly Attempt[], today: string): DayProgress {
  const pool = playable(allQuestions, settings.includeDraft)
  // 姉妹問題の組は1問と数える。復習の残りは、ホームの数と合うよう、前回選んだ範囲で数える（docs/plan.md 6章81・91）
  const units = unitPool(pool, sisterUnits)
  const pace = dailyPace(units, unitAttempts(attempts, pool, sisterUnits), today)
  const dueLeft = summarizeBoxes(unitPool(reviewPool(pool, settings.lastSetup), sisterUnits), cards, today).due
  return { dueLeft, done: pace?.done ?? 0, target: pace?.target ?? 0 }
}

export function PlayScreen() {
  const navigate = useNavigate()
  // undefined＝読み込み中、null＝解いている途中の出題がない
  const [session, setSession] = useState<SessionState | null | undefined>(undefined)
  const [settings, setSettings] = useState<StudySettings | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [error, setError] = useState<string | null>(null)
  // 今日の分の進み具合（見出しに出し、復習が終わった・目安に届いたときに知らせる）
  const [progress, setProgress] = useState<DayProgress | null>(null)
  const progressDay = useRef('')
  /** 開いたまま日付（午前4時）をまたいでいたら、今日の分を数え直して返す。またいでいなければ null（docs/plan.md 6章90） */
  const recountOnNewDay = async (now: Date): Promise<DayProgress | null> => {
    const today = studyDay(now)
    if (settings === null || progressDay.current === '' || progressDay.current === today) return null
    progressDay.current = today
    const counted = countProgress(settings, await loadCards(), await repo.getAttempts(), today)
    setProgress(counted)
    return counted
  }
  const recount = useRef(recountOnNewDay)
  recount.current = recountOnNewDay
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === 'visible') void recount.current(new Date()).catch(() => undefined)
    }
    document.addEventListener('visibilitychange', onReturn)
    window.addEventListener('focus', onReturn)
    return () => {
      document.removeEventListener('visibilitychange', onReturn)
      window.removeEventListener('focus', onReturn)
    }
  }, [])
  // 解いている途中の答え（同じ問題を表示し直したとき、入れかけの答えと選択肢の並びを戻す）
  const draft = useRef<(Draft & { key: string }) | null>(null)
  // 問題ごとのこれまでの解答（採点のあとに、前の結果を1行出すため。解くたびに足していく）
  const history = useRef<Map<string, Attempt[]>>(new Map())
  // 問題文のカード（流れて見えなくなったかを QuestionPeek が見る）
  const cardRef = useRef<HTMLElement>(null)

  useEffect(() => {
    Promise.all([repo.getSession(), repo.getSettings(), loadCards(), repo.getAttempts()])
      .then(([loadedSession, loadedSettings, cards, attempts]) => {
        const today = studyDay(new Date())
        const byQuestion = new Map<string, Attempt[]>()
        for (const a of attempts) {
          const key = unitKey(sisterUnits, a.questionId)
          byQuestion.set(key, [...(byQuestion.get(key) ?? []), a])
        }
        history.current = byQuestion
        progressDay.current = today
        setProgress(countProgress(loadedSettings, cards, attempts, today))
        setSettings(loadedSettings)
        setSession(loadedSession)
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [])

  if (error) return <Notice>記録の保存領域が使えません（{error}）。ブラウザの設定を確認してください。</Notice>
  if (session === undefined || settings === null) return <Notice>読み込み中…</Notice>
  if (session === null) {
    return (
      <Notice>
        解いている途中の問題はありません。
        <Link to="/" className="mt-3 block rounded-lg bg-brand-700 py-3 text-center font-bold text-white">
          ホームへ
        </Link>
      </Notice>
    )
  }

  const show = (next: SessionState) => {
    // 1問だけの解き直しは、問題も位置も前と同じになる。前に入れた答えを残さない（docs/plan.md 6章90）
    draft.current = null
    setOutcome(null)
    setSession(next)
    window.scrollTo(0, 0)
  }

  // 解説を見ているあいだは、その問題を解き終えたあとの状態で数える
  const current = outcome ? outcome.next : session
  const endless = session.setup !== undefined
  const total = session.questionIds.length
  // 「終わる」はない（過去問道場と同じ。やめたいときは題名やタブでホームへ。解いた分は1問ごとに保存済み）。
  // 成績の画面は、問数を決めた出題（今日の復習・解き直し）を解き終えたときと、範囲の問題が尽きたときだけ出す
  if (session.index >= total) {
    return (
      <Summary
        session={current}
        endless={endless}
        onClose={() => {
          void repo.clearSession().then(() => navigate('/'))
        }}
        settings={settings}
        onReviewMore={async () => {
          // 「今日の復習だけ」は1回50問まで。残りがあれば、続けて次の回を始める
          const cards = await loadCards()
          const picked = pickForReview(reviewPool(playable(allQuestions, settings.includeDraft), settings.lastSetup), cards, studyDay(new Date()), Math.random, sisterUnits)
          if (picked.length === 0) return
          const next: SessionState = { mode: 'review', questionIds: picked.map((q) => q.id), index: 0, results: [], startedAt: new Date().toISOString() }
          await repo.saveSession(next)
          show(next)
        }}
        onRetry={async () => {
          // 今回まちがえた問題だけを、続けて解き直す（いまの出題は終える）
          const next = startRetry(current, new Date())
          if (!next) return
          await repo.saveSession(next)
          show(next)
        }}
      />
    )
  }

  const question = questionById.get(session.questionIds[session.index] ?? '')
  // 解いているあいだ、問題文が上に流れたら見出しの下に出す（答えたあとは解説の上に問題文があるので出さない）
  const peek = question && !outcome ? <QuestionPeek key={`${question.id}-${session.index}`} question={question} target={cardRef} /> : null

  /**
   * いまの問題を解き終えたあとの出題の状態を作る。
   * 問数を決めない出題では、ここで次の1問を選んで末尾に足す（解いた直後の復習箱の状態で選ぶ）。
   */
  const advance = async (result: AttemptResult, now: Date): Promise<SessionState> => {
    let questionIds = session.questionIds
    if (session.setup) {
      const cards = await loadCards()
      const pool = playable(allQuestions, settings.includeDraft)
      const attempts = [...history.current.values()].flat()
      const nextQuestion = chooseNext({ pool, cards, attempts, units: sisterUnits }, session.setup, studyDay(now), questionIds)
      if (nextQuestion) questionIds = [...questionIds, nextQuestion.id]
    }
    const next: SessionState = { ...session, questionIds, index: session.index + 1, results: [...session.results, result] }
    await repo.saveSession(next)
    return next
  }

  /** 出題できなくなった問題を飛ばす */
  const skip = async () => {
    show(await advance('unknown', new Date()))
  }

  if (!question) {
    // 問題データの更新で、出題予定の問題がなくなった場合
    return (
      <Notice>
        この問題は出題できなくなりました。
        <button type="button" onClick={() => void skip()} className="mt-3 block w-full rounded-lg bg-brand-700 py-3 font-bold text-white">
          次へ
        </button>
      </Notice>
    )
  }

  // gaveUp：途中まで入れてから「わからない」を押した。結果は「わからない」のまま、入れたところまでを正解と見比べて出す（2026-12-09 本人の希望）
  const submit = async (response: QuestionResponse | null, gaveUp = false) => {
    const now = new Date()
    const { result, score } = attemptOutcome(question, response, gaveUp)
    try {
      const before = (await recountOnNewDay(now)) ?? progress
      // 姉妹問題は組で共有した復習箱から進める（記録は解いた問題のIDで残す）
      const prev = (await loadCards()).get(question.id)
      const card = applyAnswer(prev, { questionId: question.id, rev: question.meta.rev, correct: score.correct, now })
      const attempt: Attempt = {
        uid: crypto.randomUUID(),
        questionId: question.id,
        rev: question.meta.rev,
        answeredAt: now.toISOString(),
        day: studyDay(now),
        result,
        ...(response ? { response } : {}),
      }
      await repo.recordAnswer(attempt, card)
      const historyKey = unitKey(sisterUnits, question.id)
      const pastAttempts = history.current.get(historyKey) ?? []
      const past = pastRecordText(pastAttempts, attempt.day)
      history.current.set(historyKey, [...pastAttempts, attempt])
      // 解答した時点で「次の問題から」に進めて保存する（解説を読んでいる途中で中断しても、同じ問題が二重に記録されない）
      const next = await advance(result, now)
      let milestone: Outcome['milestone'] = null
      if (before) {
        // はじめて正解したと数えるか（姉妹問題は組で1問。今日まちがえた・「わからない」にしたあとの正解は数えない）
        const firstSolve = firstSolveDay(pastAttempts) === null && firstSolveDay([...pastAttempts, attempt]) !== null
        // 前回選んだ範囲の外の問題（苦手な論点の「解く」など）は、「今日の復習」の残りに数えていない
        const inReview = reviewPool(playable(allQuestions, settings.includeDraft), settings.lastSetup).some((q) => unitKey(sisterUnits, q.id) === historyKey)
        const after = progressAfter(before, prev, card, studyDay(now), question.meta.rev, firstSolve, inReview)
        // まちがえた問題の解き直しでは知らせない（今日の分とは別の練習のため）
        if (session.mode !== 'retry') milestone = dayMilestone(before, after)
        setProgress(after)
      }
      // 画面は動かさず、入力した答えをその場に残す（見える位置への調整は AnswerForm がする）
      setOutcome({ result, response, score, card, next, milestone, past })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="space-y-4">
      {session.setup ? (
        <EndlessHeader
          session={session}
          current={current}
          matched={unitPool(matchSetup(playable(allQuestions, settings.includeDraft), session.setup), sisterUnits).length}
          progress={progress}
          peek={peek}
        />
      ) : (
        <StickyBar peek={peek}>
          <div className="flex items-center justify-between gap-2 text-sm text-slate-600">
            <p className="min-w-0 leading-tight">
              <span className="block truncate">
                {MODE_NAMES[session.mode]}　<b className="text-base text-slate-800 tabular-nums">{session.index + 1}</b> / {total}
              </span>
              <TodayLine progress={progress} />
            </p>
            <div className="flex gap-2">
              <Link to="/" className="flex h-10 shrink-0 items-center rounded-lg border border-slate-300 bg-white px-4 text-brand-700">
                中断する
              </Link>
            </div>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded bg-slate-200">
            <div className="h-full bg-brand-600" style={{ width: `${((session.index + (outcome ? 1 : 0)) / total) * 100}%` }} />
          </div>
        </StickyBar>
      )}

      <QuestionCard question={question} sectionRef={cardRef} />

      {/* 解答したあとも入力欄をそのまま残し、採点結果の色を付ける */}
      <AnswerForm
        key={`${question.id}-${session.index}`}
        question={question}
        outcome={outcome}
        onSubmit={(r, gaveUp) => void submit(r, gaveUp)}
        draft={draft.current?.key === `${question.id}-${session.index}` ? draft.current : null}
        onDraft={(d) => (draft.current = { ...d, key: `${question.id}-${session.index}` })}
      />

      {outcome && (
        <ResultPanel
          question={question}
          outcome={outcome}
          isLast={outcome.next.index >= outcome.next.questionIds.length}
          endless={endless}
          progress={progress}
          onNext={() => show(outcome.next)}
        />
      )}
    </div>
  )
}

/** 見出しの2行目：今日の目安に対する進み具合。採点するとすぐ動く（docs/plan.md 6章81） */
function TodayLine({ progress, children }: { progress: DayProgress | null; children?: React.ReactNode }) {
  const line = progress && progressLine(progress)
  return (
    <span className="block truncate text-xs text-slate-500 tabular-nums">
      {line && <span className={line.done ? 'text-emerald-700' : ''}>{line.text}</span>}
      {children}
    </span>
  )
}

/** 問数を決めない出題の見出し：何問目か、ここまでの正解数と正答率、今日の進み具合 */
function EndlessHeader({
  session,
  current,
  matched,
  progress,
  peek,
}: {
  /** いま表示している問題の位置を持つ状態 */
  session: SessionState
  /** 成績を数える状態（解説を見ているあいだは、その問題も含む） */
  current: SessionState
  matched: number
  progress: DayProgress | null
  peek: React.ReactNode
}) {
  const answered = current.results.length
  const correct = current.results.filter((r) => r === 'correct').length
  const lap = lapNumber(session.questionIds, session.index, sisterUnits)
  return (
    <StickyBar peek={peek}>
      <div className="flex items-center justify-between gap-2 text-sm text-slate-600">
        <p className="min-w-0 leading-tight tabular-nums">
          <b className="text-base text-slate-800">{session.index + 1}</b> 問目
          <span className="ml-1 text-xs">
            正解 {correct}/{answered}
            {answered > 0 && `（${Math.round((correct / answered) * 100)}％）`}
            {lap > 1 && `・${lap}周目`}
          </span>
          <TodayLine progress={progress}>
            {/* 範囲の問題数は、幅に余裕のある画面だけ */}
            <span className="hidden md:inline">・範囲 {matched} 問</span>
          </TodayLine>
        </p>
        <div className="flex shrink-0 gap-2">
          {/* スマホでは題名の帯（押すとホーム）を出さないので、ホームへの道をここに置く（docs/plan.md 6章69②。名前は下のタブと同じ） */}
          <Link to="/" className="flex h-10 items-center rounded-lg border border-slate-300 bg-white px-3 text-brand-700 md:hidden">
            ホーム
          </Link>
        </div>
      </div>
    </StickyBar>
  )
}

/**
 * 解いているあいだ、上の帯の下に固定する見出し（どこまでスクロールしても、何問目か・中断が見える）。
 * スマホ（幅768px未満）では、題名の帯を出さないので（Layout。docs/plan.md 6章69②）、画面のいちばん上に固定する
 */
function StickyBar({ children, peek = null }: { children: React.ReactNode; peek?: React.ReactNode }) {
  return (
    <div className="sticky top-[env(safe-area-inset-top)] z-10 -mx-4 -mt-4 border-b border-slate-200 bg-slate-50/95 px-4 py-2 backdrop-blur md:top-[calc(3rem+env(safe-area-inset-top))]">
      {children}
      {peek}
    </div>
  )
}

/** 問題文のカードが、見出しの下にこれだけ（px）見えていなければ、問題文の帯を出す（本文が2行ほど見えていれば出さない） */
const PEEK_MIN_VISIBLE = 64

/**
 * 問題文が上に流れて見えなくなったら、見出しのすぐ下に問題文を重ねて出す（3行。押すと全文。2026-12-12 本人の希望で2行から。docs/plan.md 6章66）。
 * 3行のままでも、帯の中を指で送って続きを読める（2026-12-12 本人の希望。6章67）。前は3行で切って「…」を付けていた。
 * 送れる箱をボタンの中に置くと端末によって送れないので、問題文の箱と「▼ 全文」のボタンを分けてある（問題文を押しても開く）。
 * 2〜3行の仕訳を入れているあいだや、長い問題で答えの欄まで下りたときも、問題の条件を見直せるように（docs/plan.md 6章49）。
 * 見出しに重ねて出すので、下の問題文や入力欄は動かない。
 */
function QuestionPeek({ question, target }: { question: Question; target: React.RefObject<HTMLElement | null> }) {
  const self = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const check = () => {
      const card = target.current
      const bar = self.current?.parentElement
      if (!card || !bar) return
      setShown(card.getBoundingClientRect().bottom - bar.getBoundingClientRect().bottom < PEEK_MIN_VISIBLE)
    }
    check()
    window.addEventListener('scroll', check, { passive: true })
    window.addEventListener('resize', check)
    // 科目を選ぶ欄の開け閉めなど、スクロールせずに位置が変わるときも見る
    const observer = new ResizeObserver(check)
    observer.observe(document.body)
    return () => {
      window.removeEventListener('scroll', check)
      window.removeEventListener('resize', check)
      observer.disconnect()
    }
  }, [target])
  // 問題文が見える所まで戻ったら、開いていた全文もたたむ
  useEffect(() => {
    if (!shown) setOpen(false)
  }, [shown])
  // 3行に収まらないときだけ、送れる印（↕）と「▼ 全文」を出す。3行に全部が見えているときは、どちらも出さない
  // （開くものがないので。2026-12-12 本人の希望。docs/plan.md 6章68）。開け閉めしたら、先頭に戻す。
  // 画面に出る前に測る（たたんだ直後に「▼ 全文」が一瞬消えないように）
  const text = useRef<HTMLDivElement>(null)
  const [overflows, setOverflows] = useState(false)
  useLayoutEffect(() => {
    const box = text.current
    if (!box || !shown) return
    box.scrollTop = 0
    setOverflows(box.scrollHeight > box.clientHeight + 1)
  }, [shown, open])
  // 開いているあいだは「▲ たたむ」を出す（開けたのは、3行に収まっていなかったから）
  const canToggle = open || overflows
  const toggle = () => {
    if (canToggle) setOpen(!open)
  }

  return (
    // data-question-peek：スマホの金額のキーが、打つ欄をこの帯の裏に置かないように位置を測る（AmountKeypad）
    <div ref={self} data-question-peek="" className={`absolute inset-x-0 top-full ${shown ? '' : 'hidden'}`}>
      <div className="flex w-full items-start gap-2 border-b border-slate-200 bg-white/95 px-4 py-1.5 text-left text-sm leading-snug text-slate-700 shadow-sm backdrop-blur">
        {/* たたんでいるときは3行ぶんの高さ（行の高さ 1.375em × 3）。中は指・ホイールで送れる。端まで送っても、下のページは動かさない */}
        <div
          ref={text}
          data-peek-text=""
          onMouseDown={keepFocus}
          onClick={toggle}
          className={`min-w-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain ${open ? 'max-h-[45vh] whitespace-pre-wrap' : 'max-h-[calc(1.375em*3)]'}`}
        >
          {open && question.context && <span className="mb-2 block whitespace-pre-wrap rounded bg-slate-50 p-2">{question.context}</span>}
          {question.question}
          {/* たたんでいるときは、問題文を先に見せ、資料はその下に置く（送れば、開かなくても資料まで読める） */}
          {!open && question.context && <span className="mt-2 block whitespace-pre-wrap rounded bg-slate-50 p-2">{question.context}</span>}
        </div>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {canToggle && (
            <button type="button" onMouseDown={keepFocus} onClick={toggle} aria-expanded={open} className="-m-1 p-1 text-xs font-bold text-brand-700">
              {open ? '▲ たたむ' : '▼ 全文'}
            </button>
          )}
          {overflows && (
            <span aria-hidden="true" className="text-[10px] leading-none text-slate-400">
              ↕ 送れます
            </span>
          )}
        </span>
      </div>
    </div>
  )
}

/** キーボードのショートカットを受けてよいときか（文字を打っている欄・ボタンの上では受けない） */
function shortcutAllowed(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return false
  const t = e.target as HTMLElement | null
  if (!t) return true
  if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return false
  // ボタン・リンクの上の Enter は、そのボタンを押す操作にまかせる（押せなくなったボタン＝採点後の選択肢の上では、画面のショートカットにする）
  if (e.key === 'Enter' && t.closest('button:not(:disabled), a[href], summary, [role="button"]:not([aria-disabled="true"])')) return false
  return true
}

/** PC（マウスで操作する端末）でだけ、ボタンに押すキーを小さく出す */
function KeyHint({ children }: { children: React.ReactNode }) {
  return <kbd className="ml-2 hidden rounded border border-current/40 px-1 font-sans text-[11px] font-normal opacity-80 pointer-fine:inline">{children}</kbd>
}

function Notice({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl bg-white p-4 text-slate-600 shadow-sm">{children}</div>
}

function QuestionCard({ question, sectionRef }: { question: Question; sectionRef: React.Ref<HTMLElement> }) {
  const topic = topicById.get(question.topic)
  return (
    <section ref={sectionRef} className="rounded-xl bg-white p-4 shadow-sm">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span>{FIELD_NAMES[question.field]}</span>
        <span>{topic?.name ?? question.topic}</span>
        <span>{question.id}</span>
        <RevisionBadge revision={question.revision2027} />
        {question.status === 'draft' && <span className="rounded bg-rose-100 px-2 py-0.5 font-bold text-rose-800">検証待ち</span>}
      </div>
      {question.context && <p className="mb-3 whitespace-pre-wrap rounded bg-slate-50 p-3 text-sm leading-relaxed">{question.context}</p>}
      <p className="whitespace-pre-wrap text-base leading-relaxed">{question.question}</p>
    </section>
  )
}

const MODE_NAMES: Record<SessionState['mode'], string> = { review: '今日の復習', custom: '出題', retry: 'まちがえた問題の解き直し' }

const BANNERS: Record<AttemptResult, { text: string; style: string }> = {
  correct: { text: '正解', style: 'bg-emerald-600' },
  wrong: { text: '不正解', style: 'bg-rose-600' },
  unknown: { text: 'わからない', style: 'bg-slate-500' },
}

/** 採点した瞬間に画面のまん中に一瞬出すマーク。「わからない」は出さない */
const FLASHES: Record<AttemptResult, { mark: string; text: string; style: string } | null> = {
  correct: { mark: '○', text: '正解', style: 'text-emerald-600 ring-emerald-500' },
  wrong: { mark: '×', text: '不正解', style: 'text-rose-600 ring-rose-500' },
  unknown: null,
}

/**
 * 答えの入力欄。解答したあと（outcome あり）は、入力したときの形のまま読み取り専用にして、
 * 上に正誤の帯を出し、まちがえた欄を赤くする。
 */
/** 解いている途中の答え（画面を作り直しても戻せるように、PlayScreen が持っておく） */
interface Draft {
  choices: string[]
  journal: JournalResponse
  numeric: NumericInputValue[]
}

function AnswerForm({
  question,
  outcome,
  onSubmit,
  draft,
  onDraft,
}: {
  question: Question
  outcome: Outcome | null
  /** gaveUp：途中まで入れた答えのまま「わからない」を押した */
  onSubmit: (response: QuestionResponse | null, gaveUp?: boolean) => void
  /** 前に入れかけていた答え（なければ null） */
  draft: Draft | null
  onDraft: (draft: Draft) => void
}) {
  // 選択肢は問題を出すたびに並べ替える（位置で覚えてしまうのを防ぐ）。入れかけから戻ったときは同じ並びにする
  const choices = useMemo(() => draft?.choices ?? shuffle(question.choices), [question, draft])
  const [journal, setJournal] = useState<JournalResponse>(draft?.journal ?? EMPTY_JOURNAL)
  const [numeric, setNumeric] = useState<NumericInputValue[]>(draft?.numeric ?? [])
  const saveDraft = useRef(onDraft)
  saveDraft.current = onDraft
  useEffect(() => {
    saveDraft.current({ choices, journal, numeric })
  }, [choices, journal, numeric])
  const [choice, setChoice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const card = useRef<HTMLElement>(null)
  // 問題が出た直後の押しまちがい（前の問題の「次の問題へ」の2回押し）で、選択肢を選ばないようにする
  const [shownAt] = useState(() => performance.now())

  const answered = outcome !== null
  useEffect(() => {
    // 採点したら、正誤の帯が画面の上に来るところまで動かす（問題文はもう読んだので上に流してよい。下に正解と解説が続く）
    if (!answered) return
    // スマホの金額のキーのために付けた下の余白は、もういらないので先に外す（解説の下に空白を残さない。docs/plan.md 6章69①）
    releaseKeypadSpace()
    card.current?.scrollIntoView({ block: 'start' })
  }, [answered])

  // 採点した答え。「わからない」は採点していないので null（入力欄は出さない）
  const scored = outcome?.response ?? null
  // 正解と見比べて、まちがいの欄を赤く・正しい答えを緑で出すか（まちがえたとき、途中まで入れて「わからない」にしたとき）
  const compared = outcome?.result === 'wrong' || (outcome?.result === 'unknown' && scored !== null)
  // 仕訳・数値で正解したときは、入力欄の形（1行ごとに大きな枠）をやめ、小さな表にして解説を上に寄せる。
  // まちがえたときは、どの欄がちがうかを見せるため入力欄の形のまま（docs/plan.md 6章49）
  const compact = outcome?.result === 'correct' && question.type !== 'choice'

  // 択一は、選んだらすぐ解答にする（「解答する」を押す手間をはぶく）。タップでも数字キーでも同じ。問題が出た直後は押しまちがいとして受けない
  const pickChoice = (c: string) => {
    if (question.type !== 'choice' || busy || performance.now() - shownAt < TAP_GUARD_MS) return
    setChoice(c)
    send({ type: 'choice', choice: c })
  }

  let response: QuestionResponse
  let input: React.ReactNode
  if (question.type === 'journal') {
    // 足したまま何も入れなかった行は、答えに含めない（採点後の表示にも出さない）
    const filled = withoutBlankLines(journal)
    response = { type: 'journal', ...filled }
    const maxRows = Math.max(MAX_ROWS, question.answer.debit.length, question.answer.credit.length)
    const marks = scored?.type === 'journal' ? markJournal(question.answer, scored) : undefined
    const corrections = scored?.type === 'journal' && compared ? journalCorrections(question.answer, scored) : undefined
    input = (
      <JournalInput
        choices={choices}
        value={outcome ? filled : journal}
        onChange={setJournal}
        maxRows={maxRows}
        onComplete={(submit) => (submit ? trySubmitRef.current() : undefined)}
        balanceCheck
        autoPick={!outcome}
        {...(marks ? { marks } : {})}
        {...(corrections ? { corrections } : {})}
      />
    )
  } else if (question.type === 'numeric') {
    response = { type: 'numeric', values: question.answer.values.map((_, i) => numeric[i] ?? { value: null }) }
    const marks = scored?.type === 'numeric' ? markNumeric(question.answer, scored) : undefined
    input = <NumericInput asks={question.answer.values} value={numeric} onChange={setNumeric} onComplete={(submit) => (submit ? trySubmitRef.current() : undefined)} autoFocus={!outcome} {...(marks ? { marks } : {})} />
  } else {
    response = { type: 'choice', choice }
    input = <ChoiceInput choices={choices} value={choice} onChange={pickChoice} keyHints={!scored} {...(scored ? { correct: question.answer.choice } : {})} />
  }

  const send = (r: QuestionResponse | null, gaveUp = false) => {
    if (busy) return
    setBusy(true)
    onSubmit(r, gaveUp)
  }

  // 入れていない欄がある・借方と貸方の合計が合わないあいだは、「解答する」を押せない（Enter でも採点しない）。
  // そういう答えは必ず不正解なので、押しまちがいで採点しないように。知らせの帯は出さず、ボタンの上に理由を小さく1行出す。
  // 答えが分からないときは「わからない」（docs/plan.md 6章42。2026-12-09 本人の希望で、一度知らせてもう一度押せば採点する形から変えた）
  // 理由の決め方は domain/scoring.ts の submitBlockReason（「仕訳なし」の誤用 → 入れていない欄 → 片側が空 → 合計が合わない）
  const blockReason = submitBlockReason(question, response)
  const canSubmit = question.type !== 'choice' && hasInput(response) && blockReason === null
  // 理由の1行は、解答しようとした（Enter・「解答する」を押した）ときから出す。入れている途中は出さない（2026-12-09 本人の希望）
  const [triedBlocked, setTriedBlocked] = useState(false)
  /** 解答する。押せないとき（入れていない欄・合計が合わない）は false */
  const trySubmit = (): boolean => {
    if (busy || question.type === 'choice' || !hasInput(response)) return false
    if (blockReason !== null) {
      setTriedBlocked(true)
      return false
    }
    send(response)
    return true
  }
  // 入力欄の Enter から呼ぶ（いちばん新しい答えで採点する）。スマホのキーの「入力」は答えを欄に入れるだけで、ここへは来ない
  // （onComplete の submit が false。解答は下の「解答する」だけ。2026-12-12 本人の指摘。docs/plan.md 6章65）
  const trySubmitRef = useRef(trySubmit)
  trySubmitRef.current = trySubmit

  // 「わからない」は1回で正解を見る（2026-12-08 本人の希望。表示直後の押しまちがいは ActionBar の TAP_GUARD_MS で防ぐ）
  // 途中まで入れていたら、その答えも渡す（正解と見比べて、まちがいの欄・足りない欄を赤く出す。結果は「わからない」のまま）
  const sendUnknown = () => {
    if (question.type !== 'choice' && hasInput(response)) send(response, true)
    else send(null)
  }
  const sendUnknownRef = useRef(sendUnknown)
  sendUnknownRef.current = sendUnknown
  const pressUnknown = () => {
    if (busy) return
    // 打ちかけの式は、答えにしてから渡す（前は、式になる前の数が記録に残った。docs/plan.md 6章90）
    const settled = settleActiveFormula()
    // 入れた答えは採点後も欄の形のまま残るので、欄からカーソルを外す（外さないと、解説の画面の Enter が欄に取られて次へ進めない）
    ;(document.activeElement as HTMLElement | null)?.blur()
    if (settled === 'committed') window.setTimeout(() => sendUnknownRef.current(), 0)
    else sendUnknown()
  }

  // PCのキーボード：Enter＝解答する、1〜8＝選択肢を選ぶ、Ctrl＋Enter＝わからない
  const keys = useRef({ trySubmit, pick: (_: string) => {}, canSubmit: false, unknown: pressUnknown })
  keys.current = {
    trySubmit,
    pick: pickChoice,
    // 押せないとき（理由あり）も Enter で trySubmit を呼び、理由の1行を出す
    canSubmit: question.type !== 'choice' && hasInput(response),
    unknown: pressUnknown,
  }
  useEffect(() => {
    if (answered) return
    // Ctrl＋Enter（Mac は ⌘＋Enter）＝「わからない」。1回で正解を見る（2026-12-09 本人の希望。docs/plan.md 6章53）。
    // 入力欄の Enter（次の欄へ・解答する）より先に受けて止める（Ctrl を押しながらの Enter で採点してしまわないように）。
    // 問題が出た直後は、前の問題の「次の問題へ」の押しまちがいとして受けない
    const onUnknownKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.shiftKey || e.altKey) return
      if (e.isComposing || e.keyCode === 229) return
      if (!(e.ctrlKey || e.metaKey)) {
        // ふつうの Enter も、押しっぱなしと、問題が出た直後（「次の問題へ」の Enter の2回押し）は受けない。前は、空のまま次の欄や向きの
        // ボタンへ進んだり、先頭の科目が勝手に選ばれたりして、続けて打った数字がちがう所に入った（2026-12-22。docs/plan.md 6章90）
        if (e.repeat || performance.now() - shownAt < TAP_GUARD_MS) {
          e.preventDefault()
          e.stopPropagation()
        }
        return
      }
      e.preventDefault()
      e.stopPropagation()
      if (e.repeat || performance.now() - shownAt < TAP_GUARD_MS) return
      keys.current.unknown()
    }
    window.addEventListener('keydown', onUnknownKey, true)
    const onKey = (e: KeyboardEvent) => {
      if (!shortcutAllowed(e)) return
      if (e.key === 'Enter' && keys.current.canSubmit) {
        e.preventDefault()
        keys.current.trySubmit()
        return
      }
      if (question.type === 'choice' && /^[1-8]$/.test(e.key)) {
        const c = choices[Number(e.key) - 1]
        if (c === undefined) return
        e.preventDefault()
        keys.current.pick(c)
        return
      }
      // どの欄にもカーソルがないときに数字を打ったら、最初の空の金額の欄に入れる（「2問目以降、数字が入力できない」の守り。docs/plan.md 6章90）。
      // 科目を選ぶ欄が開いているとき・科目や向きのボタンの上では、これまでどおり
      if (/^[0-9０-９]$/.test(e.key) && usesKeyboard() && !anyLayerOpen()) {
        if (e.target instanceof Element && e.target.closest('[aria-expanded], [data-direction-buttons]')) return
        const empty = [...(card.current?.querySelectorAll<HTMLInputElement>(OPEN_AMOUNT_SELECTOR) ?? [])].find((el) => el.value === '')
        // 欄に移すだけで、打った数字はブラウザが欄に入れる
        empty?.focus({ preventScroll: true })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onUnknownKey, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [answered, question.type, choices, shownAt])

  const banner = outcome ? BANNERS[outcome.result] : null
  const flash = outcome ? FLASHES[outcome.result] : null

  return (
    <>
      {flash && (
        // 採点すると正誤の帯が見出しのすぐ下に来るので、その帯の上に重ねて出す（画面のまん中に出すと、入れた答えが一瞬読めない。docs/plan.md 6章49）
        <div className="pointer-events-none fixed inset-x-0 top-[calc(6.75rem+env(safe-area-inset-top))] z-20 flex justify-center" aria-hidden>
          <div className={`result-flash flex h-12 items-center gap-2 rounded-full bg-white/95 px-6 shadow-lg ring-4 ${flash.style}`}>
            <span className="text-3xl leading-none font-bold">{flash.mark}</span>
            <span className="text-lg font-bold">{flash.text}</span>
          </div>
        </div>
      )}
      {/* scroll-m：上の見出しと下の操作ボタンに隠れない位置で止める */}
      <section ref={card} className="scroll-mt-16 scroll-mb-24 overflow-hidden rounded-xl bg-white shadow-sm md:scroll-mt-28">
        {banner && (
          <p className={`px-4 py-2 text-lg font-bold text-white ${banner.style}`} role="status">
            {banner.text}
          </p>
        )}
        {compared && question.type === 'journal' && scored?.type === 'journal' && isSwapped(question.answer, scored) && (
          <p className="bg-rose-50 px-4 py-2 text-sm font-bold text-rose-800">借方と貸方が逆です。左右を入れかえると正解です。</p>
        )}
        {compared && question.type === 'journal' && scored?.type === 'journal' && hasDuplicatedAccount(scored) && (
          <p className="bg-rose-50 px-4 py-2 text-sm font-bold text-rose-800">
            同じ科目を同じ側に2行以上入れています（赤い科目）。本試験では、それだけで不正解です。1行にまとめて、合計の金額を入れてください。
            {matchesWhenMerged(question.answer, scored) && '合計の金額は合っています。'}
          </p>
        )}
        {(!outcome || scored) && (
          <div className="p-4">
            {outcome && (
              <h3 className="mb-2 text-xs font-bold text-slate-500">
                あなたの答え
                {compact && '（正解と同じ）'}
                {outcome.result === 'unknown' && '（途中まで）'}
                {compared && question.type !== 'choice' && (
                  <span className="ml-1 text-rose-700">（赤い欄がまちがい。緑の「正：」が正しい答え）</span>
                )}
              </h3>
            )}
            {compact && scored?.type === 'journal' ? (
              <JournalTable debit={scored.debit} credit={scored.credit} />
            ) : compact ? (
              <CorrectAnswer question={question} />
            ) : (
              input
            )}
          </div>
        )}
      </section>
      {!outcome && (
        <ActionBar
          note={
            triedBlocked && blockReason !== null && hasInput(response) ? (
              // 「解答する」を押せない理由。知らせの帯にはせず、小さく1行だけ
              <p className="mb-1.5 text-center text-xs text-slate-500">{blockReason}</p>
            ) : question.type === 'choice' ? (
              <p className="mb-2 text-center text-xs text-slate-500">選択肢を押すと、すぐ採点します。</p>
            ) : null
          }
        >
          <button
            type="button"
            // マウスで押してもフォーカスを残さない（あとの Enter がこのボタンに行かないように）
            onMouseDown={keepFocus}
            onClick={pressUnknown}
            disabled={busy}
            className="h-12 flex-1 rounded-lg border border-slate-300 bg-white text-sm text-slate-600"
          >
            わからない
            <KeyHint>Ctrl＋Enter</KeyHint>
          </button>
          {question.type !== 'choice' && (
            <button
              type="button"
              // 打ちかけの式は、答えにしてから採点する（スマホでは押しても欄からフォーカスが外れないことがある。docs/plan.md 6章60）
              onClick={() => afterSettling(() => trySubmitRef.current())}
              // 理由があって押せないときは、灰色にして押すと理由を出す（disabled にすると押しても何も起きず、理由が分からない）
              // まだ何も入れていないときも disabled にはしない（disabled のボタンを押すと、入力欄からカーソルが外れるのを止められない。docs/plan.md 6章90）
              disabled={busy}
              aria-disabled={!canSubmit || undefined}
              className={`h-12 flex-[2] rounded-lg font-bold text-white disabled:bg-slate-300 ${canSubmit ? 'bg-brand-700' : 'bg-slate-300'}`}
            >
              解答する
              <KeyHint>Enter</KeyHint>
            </button>
          )}
        </ActionBar>
      )}
    </>
  )
}

/**
 * 帯が出てから、押しても無視するまでの時間（ミリ秒）。
 * 「解答する」と「次の問題へ」、「次の問題へ」と「わからない」は同じ場所に入れかわりで出るので、
 * 2回続けて押すと、読む前の解説を飛ばしたり、読んでいない次の問題を「わからない」にしたりしてしまう。
 */
const TAP_GUARD_MS = 450
/** 解説の画面で、採点の Enter のすぐあとの Enter を受けない時間（ミリ秒）。2回続けての押しまちがいだけを防ぐ */
const NEXT_KEY_GUARD_MS = 300

/** 画面下に固定する操作ボタンの帯。note はボタンの上に出す短い知らせ */
function ActionBar({ children, note = null }: { children: React.ReactNode; note?: React.ReactNode }) {
  const [shownAt] = useState(() => performance.now())
  return (
    <div
      data-action-bar
      className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white/95 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] backdrop-blur"
      // PCで「次の問題へ」を2回押すと、2回目が次の問題の「解答する」に当たり、最初の欄に置いたカーソルが外れて数字が入らなかった
      // （2026-12-22。docs/plan.md 6章90）
      onMouseDown={(e) => {
        if (usesKeyboard() && performance.now() - shownAt < TAP_GUARD_MS) keepFocus(e)
      }}
      onClickCapture={(e) => {
        if (performance.now() - shownAt < TAP_GUARD_MS) {
          e.stopPropagation()
          e.preventDefault()
        }
      }}
    >
      <div className="mx-auto max-w-3xl px-4">
        {note}
        <div className="flex gap-2">{children}</div>
      </div>
    </div>
  )
}

function nextReviewText(card: CardState, now: Date): string {
  if (card.mastered) return '習得しました。この問題は復習に出なくなります。'
  const days = daysBetween(studyDay(now), card.dueDay)
  const when = days <= 0 ? '今日' : days === 1 ? '明日' : `${days}日後`
  // 箱の番号・間隔は「いつ」とくり返しになるので出さない（2026-12-08、表示を簡素に）
  return `次の復習は${when}`
}

function ResultPanel({
  question,
  outcome,
  isLast,
  endless,
  progress,
  onNext,
}: {
  question: Question
  outcome: Outcome
  isLast: boolean
  endless: boolean
  progress: DayProgress | null
  onNext: () => void
}) {
  const [flagged, setFlagged] = useState<boolean | null>(null)
  // 解説の上の問題文を、はじめから開いておくか（縦に余裕のある広い画面だけ）
  const [openQuestion] = useState(() => window.matchMedia('(min-width: 1024px) and (min-height: 700px)').matches)

  // PCのキーボード：Enter＝次の問題へ。押しっぱなし（キーのくり返し）と、採点の Enter の直後の2回押し（0.3秒以内）だけは受けない。
  // 以前は0.9秒待っていたが、正解を見てすぐ Enter を押すと受けず、2回押すことになっていた（2026-12-09 本人の希望で1回に）
  const [shownAt] = useState(() => performance.now())
  const next = useRef(onNext)
  next.current = onNext
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || !shortcutAllowed(e) || performance.now() - shownAt < NEXT_KEY_GUARD_MS) return
      e.preventDefault()
      next.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shownAt])

  useEffect(() => {
    void repo.getFlags().then((flags) => setFlagged(flags.some((f) => f.questionId === question.id)))
  }, [question.id])

  const [flagBusy, setFlagBusy] = useState(false)
  const [flagError, setFlagError] = useState(false)
  const toggleFlag = async () => {
    if (flagged === null || flagBusy) return
    setFlagBusy(true)
    try {
      if (flagged) await repo.removeFlag(question.id)
      else await repo.setFlag({ questionId: question.id, rev: question.meta.rev, flaggedAt: new Date().toISOString() })
      setFlagged(!flagged)
      setFlagError(false)
    } catch {
      setFlagError(true)
    } finally {
      setFlagBusy(false)
    }
  }

  return (
    <>
      {outcome.milestone && (
        // 区切りの知らせは、解説の上に1行だけ控えめに出す
        <p className="px-1 text-sm text-emerald-700" role="status">
          {outcome.milestone === 'goal'
            ? '今日の目安に届きました。'
            : `今日の復習が済みました。${endless && progress && progress.done < progress.target ? 'ここからは新しい問題が出ます。' : ''}`}
        </p>
      )}
      <section className="rounded-xl bg-white shadow-sm">
        <div className="space-y-4 p-4">
          {/* 解説を読みながら問題を確かめられるよう、ここにも問題文を置く。スマホはたたみ、縦に余裕のあるPCは開いておく（docs/plan.md 6章46） */}
          <details className="rounded-lg bg-slate-50 p-3" open={openQuestion || undefined}>
            <summary onMouseDown={keepFocus} className="cursor-pointer text-sm font-bold text-brand-800">問題文を見る</summary>
            {question.context && <p className="mt-2 whitespace-pre-wrap rounded bg-white p-2 text-sm leading-relaxed">{question.context}</p>}
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{question.question}</p>
          </details>
          {/* 正解したときは、上に残っている自分の答えがそのまま正解なので、くり返さない */}
          {outcome.result !== 'correct' && (
            <div>
              <h3 className="mb-1 text-xs font-bold text-slate-500">正解</h3>
              <CorrectAnswer question={question} />
            </div>
          )}
          <div>
            <h3 className="mb-1 text-xs font-bold text-slate-500">解説</h3>
            <Explanation question={question} />
            <AccountKinds question={question} />
          </div>
          {question.note && (
            <div className="rounded-lg bg-brand-50 p-3">
              <h3 className="mb-1 text-xs font-bold text-brand-800">関連メモ</h3>
              <p className="whitespace-pre-wrap text-sm leading-relaxed">{question.note}</p>
            </div>
          )}
          <p className="text-sm text-slate-500">
            {outcome.past}
            <span className="block">{nextReviewText(outcome.card, new Date(outcome.card.lastAnsweredAt))}</span>
          </p>
          {/* 解説を読んだあと、資料や問題文を確かめに戻る（採点すると問題文は画面の上に流れているため） */}
          <button type="button" onMouseDown={keepFocus} onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="h-10 text-sm font-bold text-brand-700">
            ↑ 問題文を見直す
          </button>
        </div>
      </section>

      <button
        type="button"
        onMouseDown={keepFocus}
        onClick={() => void toggleFlag()}
        disabled={flagBusy}
        aria-pressed={flagged ?? false}
        className={`h-12 w-full rounded-lg border text-sm ${
          flagged ? 'border-amber-500 bg-amber-50 font-bold text-amber-900' : 'border-slate-300 bg-white text-slate-600'
        }`}
      >
        {flagged ? '疑義の印を付けました（押すと外す）' : 'この問題・解説はおかしい？ 疑義の印を付ける'}
      </button>
      {flagError && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-bold text-rose-800" role="alert">
          疑義の印を保存できませんでした。ブラウザの容量や設定を確かめてください。
        </p>
      )}

      <ActionBar>
        <button type="button" onClick={onNext} className="h-12 flex-1 rounded-lg bg-brand-700 font-bold text-white">
          {isLast ? '結果を見る' : '次の問題へ'}
          <KeyHint>Enter</KeyHint>
        </button>
      </ActionBar>
    </>
  )
}

const RESULT_MARKS: Record<AttemptResult, { mark: string; style: string }> = {
  correct: { mark: '○', style: 'text-emerald-700' },
  wrong: { mark: '×', style: 'text-rose-700' },
  unknown: { mark: '？', style: 'text-slate-500' },
}

function Summary({
  session,
  endless,
  onClose,
  settings,
  onReviewMore,
  onRetry,
}: {
  session: SessionState
  /** 問数を決めない出題か */
  endless: boolean
  onClose: () => void
  settings: StudySettings
  /** 今日の復習を、続けて次の回で解く */
  onReviewMore: () => Promise<void>
  /** 今回まちがえた問題だけを解き直す */
  onRetry: () => Promise<void>
}) {
  const correct = session.results.filter((r) => r === 'correct').length
  const answered = session.results.length
  const missed = missedIds(session).length
  // 「今日の復習だけ」を解き終えたとき、期日の来た問題がまだ残っているか（1回50問までのため）
  const reviewDone = session.mode === 'review'
  const [remaining, setRemaining] = useState(0)
  useEffect(() => {
    if (!reviewDone) return
    void loadCards().then((cards) => {
      setRemaining(dueQuestions(unitPool(reviewPool(playable(allQuestions, settings.includeDraft), settings.lastSetup), sisterUnits), cards, studyDay(new Date())).length)
    })
  }, [reviewDone, settings])
  return (
    <div className="space-y-4">
      <section className="rounded-xl bg-white p-4 text-center shadow-sm">
        <h2 className="text-sm text-slate-500">{endless ? '今回の成績' : 'おつかれさまでした'}</h2>
        <p className="mt-2 text-3xl font-bold">
          {correct}
          <span className="mx-1 text-base font-normal">/</span>
          {answered}
          <span className="ml-1 text-base font-normal">問 正解</span>
        </p>
        {answered > 0 && <p className="mt-1 text-sm text-slate-600">正答率 {Math.round((correct / answered) * 100)}％（合格ラインは70％）</p>}
        <p className="mt-2 text-sm text-slate-500">
          {answered > 0 ? '間違えた問題と「わからない」の問題は、明日の復習に出ます。' : 'まだ1問も解いていません。'}
        </p>
        {missed > 0 && (
          <button type="button" onClick={() => void onRetry()} className="mt-3 h-12 w-full rounded-lg border border-brand-700 font-bold text-brand-700">
            まちがえた {missed} 問だけ解き直す
          </button>
        )}
        {missed > 0 && <p className="mt-1 text-xs text-slate-500">解き直しで正解しても、明日の復習には出ます。</p>}
        {remaining > 0 && (
          <>
            <p className="mt-3 text-sm font-bold text-slate-700">今日の復習が、まだ {remaining} 問残っています（1回50問まで）。</p>
            <button type="button" onClick={() => void onReviewMore()} className="mt-2 h-12 w-full rounded-lg border border-brand-700 font-bold text-brand-700">
              続けて復習する
            </button>
          </>
        )}
      </section>
      <section className={`rounded-xl bg-white p-4 shadow-sm ${answered === 0 ? 'hidden' : ''}`}>
        <p className="mb-1 text-xs text-slate-500">行を押すと、正解と解説を読み直せます。</p>
        <ul className="divide-y divide-slate-100 text-sm">
          {session.results.map((result, i) => {
            const q = questionById.get(session.questionIds[i] ?? '')
            const m = RESULT_MARKS[result]
            return (
              <li key={i}>
                <details className="group py-2">
                  <summary className="flex cursor-pointer list-none gap-2 [&::-webkit-details-marker]:hidden">
                    <span className={`w-5 shrink-0 text-center font-bold ${m.style}`}>{m.mark}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs text-slate-500">
                        {q ? `${topicById.get(q.topic)?.name ?? q.topic}・${q.id}` : session.questionIds[i]}
                      </span>
                      <span className="line-clamp-2 group-open:line-clamp-none">{q?.question ?? ''}</span>
                    </span>
                    {q && <span className="shrink-0 self-center text-xs font-bold text-brand-700 group-open:hidden">解説</span>}
                  </summary>
                  {q && (
                    <div className="mt-2 ml-7 space-y-3 rounded-lg bg-slate-50 p-3">
                      {q.context && <p className="whitespace-pre-wrap rounded bg-white p-2 text-sm leading-relaxed">{q.context}</p>}
                      <div>
                        <h3 className="mb-1 text-xs font-bold text-slate-500">正解</h3>
                        <CorrectAnswer question={q} />
                      </div>
                      <div>
                        <h3 className="mb-1 text-xs font-bold text-slate-500">解説</h3>
                        <Explanation question={q} className="text-sm" />
                      </div>
                    </div>
                  )}
                </details>
              </li>
            )
          })}
        </ul>
      </section>
      <ActionBar>
        <button type="button" onClick={onClose} className="h-12 flex-1 rounded-lg bg-brand-700 font-bold text-white">
          ホームへ
        </button>
      </ActionBar>
    </div>
  )
}
