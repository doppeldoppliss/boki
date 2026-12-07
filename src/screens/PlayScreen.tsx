import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { CorrectAnswer, RevisionBadge } from '../components/AnswerView'
import { CalculatorButton } from '../components/Calculator'
import { ChoiceInput } from '../components/ChoiceInput'
import { EMPTY_JOURNAL, JournalInput } from '../components/JournalInput'
import { keepFocus } from '../components/keyLayers'
import { NumericInput } from '../components/NumericInput'
import { Sentences } from '../components/Sentences'
import { FIELD_NAMES, allQuestions, questionById, topicById } from '../data'
import { formatAmount } from '../domain/amount'
import { BOX_INTERVAL_DAYS, applyAnswer, daysBetween, studyDay } from '../domain/leitner'
import type { CardState } from '../domain/leitner'
import { dailyPace, dayMilestone, progressAfter } from '../domain/pace'
import type { DayProgress } from '../domain/pace'
import type { Attempt, AttemptResult, SessionState, StudySettings } from '../domain/records'
import { aggregateSide, hasDuplicatedAccount, isSwapped, journalCorrections, markJournal, markNumeric, matchesWhenMerged, missingInputs, scoreQuestion, unbalancedTotals, withoutBlankLines } from '../domain/scoring'
import type { JournalResponse, NumericInput as NumericInputValue, QuestionResponse, ScoreResult } from '../domain/scoring'
import { dueQuestions, lapNumber, matchSetup, missedIds, pickForReview, pickNext, playable, shuffle, startRetry } from '../domain/session'
import { pastRecordText, summarizeBoxes } from '../domain/stats'
import type { Question } from '../domain/types'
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

export function PlayScreen() {
  const navigate = useNavigate()
  // undefined＝読み込み中、null＝解いている途中の出題がない
  const [session, setSession] = useState<SessionState | null | undefined>(undefined)
  const [settings, setSettings] = useState<StudySettings | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  // 「終わる」を押して、今回の成績を見ているところか
  const [ending, setEnding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // 今日の分の進み具合（見出しに出し、復習が終わった・目安に届いたときに知らせる）
  const [progress, setProgress] = useState<DayProgress | null>(null)
  // 解いている途中の答え（「終わる」で成績を見てから「続きを解く」で戻ったとき、入れかけの答えと選択肢の並びを戻す）
  const draft = useRef<(Draft & { key: string }) | null>(null)
  // 問題ごとのこれまでの解答（採点のあとに、前の結果を1行出すため。解くたびに足していく）
  const history = useRef<Map<string, Attempt[]>>(new Map())

  useEffect(() => {
    Promise.all([repo.getSession(), repo.getSettings(), repo.getCards(), repo.getAttempts()])
      .then(([loadedSession, loadedSettings, cardList, attempts]) => {
        const pool = playable(allQuestions, loadedSettings.includeDraft)
        const cards = new Map(cardList.map((c) => [c.questionId, c]))
        const today = studyDay(new Date())
        // 復習の残りは、出題の範囲の中で数える（「すぐ始める」は範囲の外の問題を出さないため）
        const scope = loadedSession?.setup ? matchSetup(pool, loadedSession.setup) : pool
        const pace = dailyPace(pool, cards, attempts, today)
        const byQuestion = new Map<string, Attempt[]>()
        for (const a of attempts) byQuestion.set(a.questionId, [...(byQuestion.get(a.questionId) ?? []), a])
        history.current = byQuestion
        setProgress({ dueLeft: summarizeBoxes(scope, cards, today).due, newDone: pace?.newDone ?? 0, newTarget: pace?.newTarget ?? 0 })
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
    setOutcome(null)
    setSession(next)
    window.scrollTo(0, 0)
  }

  // 解説を見ているあいだは、その問題を解き終えたあとの状態で数える
  const current = outcome ? outcome.next : session
  const endless = session.setup !== undefined
  const total = session.questionIds.length
  if (ending || session.index >= total) {
    return (
      <Summary
        session={current}
        endless={endless}
        onContinue={
          current.index < current.questionIds.length
            ? () => {
                setEnding(false)
                if (outcome) show(outcome.next)
              }
            : null
        }
        onClose={() => {
          void repo.clearSession().then(() => navigate('/'))
        }}
        includeDraft={settings.includeDraft}
        onReviewMore={async () => {
          // 「今日の復習だけ」は1回50問まで。残りがあれば、続けて次の回を始める
          const cards = new Map((await repo.getCards()).map((c) => [c.questionId, c]))
          const picked = pickForReview(playable(allQuestions, settings.includeDraft), cards, studyDay(new Date()))
          if (picked.length === 0) return
          const next: SessionState = { mode: 'review', questionIds: picked.map((q) => q.id), index: 0, results: [], startedAt: new Date().toISOString() }
          await repo.saveSession(next)
          setEnding(false)
          show(next)
        }}
        onRetry={async () => {
          // 今回まちがえた問題だけを、続けて解き直す（いまの出題は終える）
          const next = startRetry(current, new Date())
          if (!next) return
          await repo.saveSession(next)
          setEnding(false)
          show(next)
        }}
      />
    )
  }

  const question = questionById.get(session.questionIds[session.index] ?? '')

  /**
   * いまの問題を解き終えたあとの出題の状態を作る。
   * 問数を決めない出題では、ここで次の1問を選んで末尾に足す（解いた直後の復習箱の状態で選ぶ）。
   */
  const advance = async (result: AttemptResult, now: Date): Promise<SessionState> => {
    let questionIds = session.questionIds
    if (session.setup) {
      const cards = new Map((await repo.getCards()).map((c) => [c.questionId, c]))
      const pool = playable(allQuestions, settings.includeDraft)
      const nextQuestion = pickNext(pool, cards, session.setup, studyDay(now), questionIds)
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

  const submit = async (response: QuestionResponse | null) => {
    const now = new Date()
    const score = response ? scoreQuestion(question, response) : { correct: false }
    const result: AttemptResult = response === null ? 'unknown' : score.correct ? 'correct' : 'wrong'
    try {
      const prev = await repo.getCard(question.id)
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
      const pastAttempts = history.current.get(question.id) ?? []
      const past = pastRecordText(pastAttempts, attempt.day)
      history.current.set(question.id, [...pastAttempts, attempt])
      // 解答した時点で「次の問題から」に進めて保存する（解説を読んでいる途中で中断しても、同じ問題が二重に記録されない）
      const next = await advance(result, now)
      let milestone: Outcome['milestone'] = null
      if (progress) {
        const after = progressAfter(progress, prev, card, studyDay(now), question.meta.rev)
        // まちがえた問題の解き直しでは知らせない（今日の分とは別の練習のため）
        if (session.mode !== 'retry') milestone = dayMilestone(progress, after)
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
          matched={matchSetup(playable(allQuestions, settings.includeDraft), session.setup).length}
          onEnd={() => {
            setEnding(true)
            window.scrollTo(0, 0)
          }}
        />
      ) : (
        <StickyBar>
          <div className="flex items-center justify-between gap-2 text-sm text-slate-600">
            <span className="min-w-0 truncate">
              {MODE_NAMES[session.mode]}　<b className="text-base text-slate-800 tabular-nums">{session.index + 1}</b> / {total}
            </span>
            <div className="flex gap-2">
              <CalculatorButton />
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

      <QuestionCard question={question} />

      {/* 解答したあとも入力欄をそのまま残し、採点結果の色を付ける */}
      <AnswerForm
        key={`${question.id}-${session.index}`}
        question={question}
        outcome={outcome}
        onSubmit={(r) => void submit(r)}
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

/** 問数を決めない出題の見出し：何問目か、ここまでの正解数と正答率、「終わる」 */
function EndlessHeader({
  session,
  current,
  matched,
  onEnd,
}: {
  /** いま表示している問題の位置を持つ状態 */
  session: SessionState
  /** 成績を数える状態（解説を見ているあいだは、その問題も含む） */
  current: SessionState
  matched: number
  onEnd: () => void
}) {
  const answered = current.results.length
  const correct = current.results.filter((r) => r === 'correct').length
  const lap = lapNumber(session.questionIds, session.index)
  return (
    <StickyBar>
      <div className="flex items-center justify-between gap-2 text-sm text-slate-600">
        <p className="min-w-0 leading-tight tabular-nums">
          <b className="text-base text-slate-800">{session.index + 1}</b> 問目
          <span className="ml-1 text-xs">
            正解 {correct}/{answered}
            {answered > 0 && `（${Math.round((correct / answered) * 100)}％）`}
          </span>
          <span className="block text-xs text-slate-500">
            範囲 {matched} 問{lap > 1 && `・${lap}周目`}
          </span>
        </p>
        <div className="flex gap-2">
          <CalculatorButton />
          <button type="button" onClick={onEnd} className="h-10 shrink-0 rounded-lg border border-slate-300 bg-white px-4 text-brand-700">
            終わる
          </button>
        </div>
      </div>
    </StickyBar>
  )
}

/** 解いているあいだ、上の帯の下に固定する見出し（どこまでスクロールしても、何問目か・電卓・中断が見える） */
function StickyBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="sticky top-[calc(3rem+env(safe-area-inset-top))] z-10 -mx-4 -mt-4 border-b border-slate-200 bg-slate-50/95 px-4 py-2 backdrop-blur">
      {children}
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

function QuestionCard({ question }: { question: Question }) {
  const topic = topicById.get(question.topic)
  return (
    <section className="rounded-xl bg-white p-4 shadow-sm">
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

/** 入力が1つでもあるか（何も入れずに「解答する」を押すのを防ぐ） */
function hasInput(response: QuestionResponse): boolean {
  if (response.type === 'journal') return aggregateSide(response.debit).size + aggregateSide(response.credit).size > 0
  if (response.type === 'numeric') return response.values.some((v) => v.value !== null)
  return response.choice !== null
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
  onSubmit: (response: QuestionResponse | null) => void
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
    if (answered) card.current?.scrollIntoView({ block: 'start' })
  }, [answered])

  // 採点した答え。「わからない」は採点していないので null（入力欄は出さない）
  const scored = outcome?.response ?? null

  let response: QuestionResponse
  let input: React.ReactNode
  if (question.type === 'journal') {
    // 足したまま何も入れなかった行は、答えに含めない（採点後の表示にも出さない）
    const filled = withoutBlankLines(journal)
    response = { type: 'journal', ...filled }
    const maxRows = Math.max(MAX_ROWS, question.answer.debit.length, question.answer.credit.length)
    const marks = scored?.type === 'journal' ? markJournal(question.answer, scored) : undefined
    const corrections = scored?.type === 'journal' && outcome?.result === 'wrong' ? journalCorrections(question.answer, scored) : undefined
    input = (
      <JournalInput
        choices={choices}
        value={outcome ? filled : journal}
        onChange={setJournal}
        maxRows={maxRows}
        onComplete={() => trySubmitRef.current()}
        balanceCheck
        {...(marks ? { marks } : {})}
        {...(corrections ? { corrections } : {})}
      />
    )
  } else if (question.type === 'numeric') {
    response = { type: 'numeric', values: question.answer.values.map((_, i) => numeric[i] ?? { value: null }) }
    const marks = scored?.type === 'numeric' ? markNumeric(question.answer, scored) : undefined
    input = <NumericInput asks={question.answer.values} value={numeric} onChange={setNumeric} onComplete={() => trySubmitRef.current()} {...(marks ? { marks } : {})} />
  } else {
    response = { type: 'choice', choice }
    // 択一は、選んだらすぐ解答にする（「解答する」を押す手間をはぶく）
    const pick = (c: string) => {
      if (busy || performance.now() - shownAt < TAP_GUARD_MS) return
      setChoice(c)
      send({ type: 'choice', choice: c })
    }
    input = <ChoiceInput choices={choices} value={choice} onChange={pick} keyHints={!scored} {...(scored ? { correct: question.answer.choice } : {})} />
  }

  const send = (r: QuestionResponse | null) => {
    if (busy) return
    setBusy(true)
    onSubmit(r)
  }

  // 入れ忘れらしい欄があれば、採点の前に一度だけ知らせる（そのままもう一度押せば採点する）
  const [warning, setWarning] = useState<{ key: string; items: string[]; totals: { debit: number; credit: number } | null; at: number } | null>(null)
  const responseKey = JSON.stringify(response)
  const warned = warning !== null && warning.key === responseKey ? warning : null
  const trySubmit = () => {
    if (busy) return
    const items = missingInputs(question, response)
    const totals = response.type === 'journal' ? unbalancedTotals(response) : null
    if ((items.length > 0 || totals !== null) && warned === null) {
      setWarning({ key: responseKey, items, totals, at: performance.now() })
      return
    }
    // 知らせた直後の2回目の押しまちがいでは採点しない
    if (warned !== null && performance.now() - warned.at < TAP_GUARD_MS) return
    send(response)
  }
  // 入力欄の Enter から呼ぶ（いちばん新しい答えで採点する）
  const trySubmitRef = useRef(trySubmit)
  trySubmitRef.current = trySubmit

  // 「わからない」は2回押して確定する（押しまちがいで、正解を見ないまま記録されないように）。答えを変えたら1回目からにもどる
  const [unknownArmed, setUnknownArmed] = useState<{ key: string; at: number } | null>(null)
  const armed = unknownArmed !== null && unknownArmed.key === responseKey ? unknownArmed : null
  const pressUnknown = () => {
    if (busy) return
    if (armed === null) {
      setUnknownArmed({ key: responseKey, at: performance.now() })
      return
    }
    if (performance.now() - armed.at < TAP_GUARD_MS) return
    send(null)
  }

  // PCのキーボード：Enter＝解答する、1〜8＝選択肢を選ぶ
  const keys = useRef({ trySubmit, pick: (_: string) => {}, canSubmit: false })
  keys.current = {
    trySubmit,
    pick:
      question.type === 'choice'
        ? (c: string) => {
            if (busy || performance.now() - shownAt < TAP_GUARD_MS) return
            setChoice(c)
            send({ type: 'choice', choice: c })
          }
        : () => {},
    canSubmit: question.type !== 'choice' && hasInput(response),
  }
  useEffect(() => {
    if (answered) return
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
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [answered, question.type, choices])

  const banner = outcome ? BANNERS[outcome.result] : null
  const flash = outcome ? FLASHES[outcome.result] : null

  return (
    <>
      {flash && (
        <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center" aria-hidden>
          <div className={`result-flash flex h-36 w-36 flex-col items-center justify-center rounded-full bg-white/95 shadow-lg ring-4 ${flash.style}`}>
            <span className="text-6xl leading-none font-bold">{flash.mark}</span>
            <span className="mt-1 text-lg font-bold">{flash.text}</span>
          </div>
        </div>
      )}
      {/* scroll-m：上の見出しと下の操作ボタンに隠れない位置で止める */}
      <section ref={card} className="scroll-mt-28 scroll-mb-24 overflow-hidden rounded-xl bg-white shadow-sm">
        {banner && (
          <p className={`px-4 py-2 text-lg font-bold text-white ${banner.style}`} role="status">
            {banner.text}
          </p>
        )}
        {outcome?.result === 'wrong' && question.type === 'journal' && scored?.type === 'journal' && isSwapped(question.answer, scored) && (
          <p className="bg-rose-50 px-4 py-2 text-sm font-bold text-rose-800">借方と貸方が逆です。左右を入れかえると正解です。</p>
        )}
        {outcome?.result === 'wrong' && question.type === 'journal' && scored?.type === 'journal' && hasDuplicatedAccount(scored) && (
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
                {outcome.result === 'wrong' && question.type !== 'choice' && (
                  <span className="ml-1 text-rose-700">（赤い欄がまちがい。緑の「正：」が正しい答え）</span>
                )}
              </h3>
            )}
            {input}
          </div>
        )}
      </section>
      {!outcome && (
        <ActionBar
          note={
            warned ? (
              <p className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" role="alert">
                {warned.items.length > 0 && <>まだ入れていない欄があります：{warned.items.join('、')}。</>}
                {warned.totals && (
                  <>
                    借方の合計（{formatAmount(warned.totals.debit)}）と貸方の合計（{formatAmount(warned.totals.credit)}）が合っていません。
                  </>
                )}
                このまま採点するときは、もう一度「解答する」を押してください。
              </p>
            ) : question.type === 'choice' ? (
              <p className="mb-2 text-center text-xs text-slate-500">選択肢を押すと、すぐ採点します。</p>
            ) : null
          }
        >
          <button
            type="button"
            // マウスで押してもフォーカスを残さない（1回押したあとの Enter で「わからない」が確定しないように）
            onMouseDown={keepFocus}
            onClick={pressUnknown}
            disabled={busy}
            className={`h-12 flex-1 rounded-lg border text-sm ${armed ? 'border-amber-500 bg-amber-50 font-bold text-amber-900' : 'border-slate-300 bg-white text-slate-600'}`}
          >
            {armed ? 'もう一度押すと正解を見る' : 'わからない'}
          </button>
          {question.type !== 'choice' && (
            <button
              type="button"
              onClick={trySubmit}
              disabled={busy || !hasInput(response)}
              className="h-12 flex-[2] rounded-lg bg-brand-700 font-bold text-white disabled:bg-slate-300"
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

/** 画面下に固定する操作ボタンの帯。note はボタンの上に出す短い知らせ */
function ActionBar({ children, note = null }: { children: React.ReactNode; note?: React.ReactNode }) {
  const [shownAt] = useState(() => performance.now())
  return (
    <div
      data-action-bar
      className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white/95 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] backdrop-blur"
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
  // 期日より前に正解したときは箱が進まないので、間隔の日数と「いつ」が合わない。そのときは間隔を出さない
  const interval = BOX_INTERVAL_DAYS[card.box]
  return days === interval ? `次の復習は${when}（箱${card.box}・間隔${interval}日）` : `次の復習は${when}（箱${card.box}）`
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

  // PCのキーボード：Enter＝次の問題へ（採点直後の2回押しで解説を飛ばさないよう、少し待ってから受ける）
  const [shownAt] = useState(() => performance.now())
  const next = useRef(onNext)
  next.current = onNext
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !shortcutAllowed(e) || performance.now() - shownAt < TAP_GUARD_MS * 2) return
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
            : `今日の復習が済みました。${endless && progress && progress.newDone < progress.newTarget ? 'ここからは新しい問題が出ます。' : ''}`}
        </p>
      )}
      <section className="rounded-xl bg-white shadow-sm">
        <div className="space-y-4 p-4">
          {/* 解説を読みながら問題を確かめられるよう、ここにも問題文を（たたんで）置く */}
          <details className="rounded-lg bg-slate-50 p-3">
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
            <Sentences text={question.explanation} />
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
  onContinue,
  onClose,
  includeDraft,
  onReviewMore,
  onRetry,
}: {
  session: SessionState
  /** 問数を決めない出題か */
  endless: boolean
  /** まだ続きがあるとき、出題に戻る */
  onContinue: (() => void) | null
  onClose: () => void
  includeDraft: boolean
  /** 今日の復習を、続けて次の回で解く */
  onReviewMore: () => Promise<void>
  /** 今回まちがえた問題だけを解き直す */
  onRetry: () => Promise<void>
}) {
  const correct = session.results.filter((r) => r === 'correct').length
  const answered = session.results.length
  const missed = missedIds(session).length
  // 「今日の復習だけ」を解き終えたとき、期日の来た問題がまだ残っているか（1回50問までのため）
  const reviewDone = session.mode === 'review' && onContinue === null
  const [remaining, setRemaining] = useState(0)
  useEffect(() => {
    if (!reviewDone) return
    void repo.getCards().then((cards) => {
      const map = new Map(cards.map((c) => [c.questionId, c]))
      setRemaining(dueQuestions(playable(allQuestions, includeDraft), map, studyDay(new Date())).length)
    })
  }, [reviewDone, includeDraft])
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
                        <Sentences text={q.explanation} className="text-sm" />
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
        {onContinue && (
          <button type="button" onClick={onContinue} className="h-12 flex-1 rounded-lg border border-slate-300 bg-white text-sm text-slate-700">
            続きを解く
          </button>
        )}
        <button type="button" onClick={onClose} className="h-12 flex-1 rounded-lg bg-brand-700 font-bold text-white">
          {onContinue ? '終えてホームへ' : 'ホームへ'}
        </button>
      </ActionBar>
    </div>
  )
}
