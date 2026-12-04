import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { CorrectAnswer, RevisionBadge } from '../components/AnswerView'
import { ChoiceInput } from '../components/ChoiceInput'
import { EMPTY_JOURNAL, JournalInput } from '../components/JournalInput'
import { NumericInput } from '../components/NumericInput'
import { FIELD_NAMES, allQuestions, questionById, topicById } from '../data'
import { BOX_INTERVAL_DAYS, applyAnswer, daysBetween, studyDay } from '../domain/leitner'
import type { CardState } from '../domain/leitner'
import type { Attempt, AttemptResult, SessionState, StudySettings } from '../domain/records'
import { aggregateSide, markJournal, markNumeric, scoreQuestion } from '../domain/scoring'
import type { JournalResponse, NumericInput as NumericInputValue, QuestionResponse, ScoreResult } from '../domain/scoring'
import { lapNumber, matchSetup, pickNext, playable, shuffle } from '../domain/session'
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

  useEffect(() => {
    Promise.all([repo.getSession(), repo.getSettings()])
      .then(([loadedSession, loadedSettings]) => {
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
        <Link to="/setup" className="mt-3 block rounded-lg bg-brand-700 py-3 text-center font-bold text-white">
          問題を選ぶ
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
      // 解答した時点で「次の問題から」に進めて保存する（解説を読んでいる途中で中断しても、同じ問題が二重に記録されない）
      const next = await advance(result, now)
      // 画面は動かさず、入力した答えをその場に残す（見える位置への調整は AnswerForm がする）
      setOutcome({ result, response, score, card, next })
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
        <>
          <div className="flex items-center justify-between text-sm text-slate-500">
            <span>
              {session.mode === 'review' ? '今日の復習' : '出題'}　{session.index + 1} / {total}
            </span>
            <Link to="/" className="px-2 py-1 text-brand-700">
              中断する
            </Link>
          </div>
          <div className="h-1.5 overflow-hidden rounded bg-slate-200">
            <div className="h-full bg-brand-600" style={{ width: `${((session.index + (outcome ? 1 : 0)) / total) * 100}%` }} />
          </div>
        </>
      )}

      <QuestionCard question={question} />

      {/* 解答したあとも入力欄をそのまま残し、採点結果の色を付ける */}
      <AnswerForm key={`${question.id}-${session.index}`} question={question} outcome={outcome} onSubmit={(r) => void submit(r)} />

      {outcome && (
        <ResultPanel
          question={question}
          outcome={outcome}
          isLast={outcome.next.index >= outcome.next.questionIds.length}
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
    <div className="flex items-center justify-between gap-2 text-sm text-slate-500">
      <div>
        <p>
          <b className="text-base text-slate-800">{session.index + 1}</b> 問目
          <span className="ml-2 text-xs">
            （範囲 {matched} 問{lap > 1 && `・${lap}周目`}）
          </span>
        </p>
        <p className="text-xs tabular-nums">
          正解 {correct} / {answered} 問{answered > 0 && `　正答率 ${Math.round((correct / answered) * 100)}％`}
        </p>
      </div>
      <button type="button" onClick={onEnd} className="h-10 shrink-0 rounded-lg border border-slate-300 bg-white px-4 text-brand-700">
        終わる
      </button>
    </div>
  )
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
        <span className="text-slate-400">{question.id}</span>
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

const BANNERS: Record<AttemptResult, { text: string; style: string }> = {
  correct: { text: '正解', style: 'bg-emerald-600' },
  wrong: { text: '不正解', style: 'bg-rose-600' },
  unknown: { text: 'わからない', style: 'bg-slate-500' },
}

/**
 * 答えの入力欄。解答したあと（outcome あり）は、入力したときの形のまま読み取り専用にして、
 * 上に正誤の帯を出し、まちがえた欄を赤くする。
 */
function AnswerForm({
  question,
  outcome,
  onSubmit,
}: {
  question: Question
  outcome: Outcome | null
  onSubmit: (response: QuestionResponse | null) => void
}) {
  // 選択肢は問題を出すたびに並べ替える（位置で覚えてしまうのを防ぐ）
  const choices = useMemo(() => shuffle(question.choices), [question])
  const [journal, setJournal] = useState<JournalResponse>(EMPTY_JOURNAL)
  const [numeric, setNumeric] = useState<NumericInputValue[]>([])
  const [choice, setChoice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const card = useRef<HTMLElement>(null)

  const answered = outcome !== null
  useEffect(() => {
    // 採点結果が画面の外にあるときだけ、見えるところまで動かす（見えていれば動かさない）
    if (answered) card.current?.scrollIntoView({ block: 'nearest' })
  }, [answered])

  // 採点した答え。「わからない」は採点していないので null（入力欄は出さない）
  const scored = outcome?.response ?? null

  let response: QuestionResponse
  let input: React.ReactNode
  if (question.type === 'journal') {
    response = { type: 'journal', ...journal }
    const maxRows = Math.max(MAX_ROWS, question.answer.debit.length, question.answer.credit.length)
    const marks = scored?.type === 'journal' ? markJournal(question.answer, scored) : undefined
    input = <JournalInput choices={choices} value={journal} onChange={setJournal} maxRows={maxRows} {...(marks ? { marks } : {})} />
  } else if (question.type === 'numeric') {
    response = { type: 'numeric', values: question.answer.values.map((_, i) => numeric[i] ?? { value: null }) }
    const marks = scored?.type === 'numeric' ? markNumeric(question.answer, scored) : undefined
    input = <NumericInput asks={question.answer.values} value={numeric} onChange={setNumeric} {...(marks ? { marks } : {})} />
  } else {
    response = { type: 'choice', choice }
    input = <ChoiceInput choices={choices} value={choice} onChange={setChoice} {...(scored ? { correct: question.answer.choice } : {})} />
  }

  const send = (r: QuestionResponse | null) => {
    if (busy) return
    setBusy(true)
    onSubmit(r)
  }

  const banner = outcome ? BANNERS[outcome.result] : null

  return (
    <>
      {/* scroll-m：上の見出しと下の操作ボタンに隠れない位置で止める */}
      <section ref={card} className="scroll-mt-16 scroll-mb-24 overflow-hidden rounded-xl bg-white shadow-sm">
        {banner && (
          <p className={`px-4 py-2 text-lg font-bold text-white ${banner.style}`} role="status">
            {banner.text}
          </p>
        )}
        {(!outcome || scored) && (
          <div className="p-4">
            {outcome && (
              <h3 className="mb-2 text-xs font-bold text-slate-500">
                あなたの答え
                {outcome.result === 'wrong' && question.type !== 'choice' && <span className="ml-1 text-rose-700">（赤い欄がまちがい）</span>}
              </h3>
            )}
            {input}
          </div>
        )}
      </section>
      {!outcome && (
        <ActionBar>
          <button type="button" onClick={() => send(null)} disabled={busy} className="h-12 flex-1 rounded-lg border border-slate-300 bg-white text-sm text-slate-600">
            わからない
          </button>
          <button
            type="button"
            onClick={() => send(response)}
            disabled={busy || !hasInput(response)}
            className="h-12 flex-[2] rounded-lg bg-brand-700 font-bold text-white disabled:bg-slate-300"
          >
            解答する
          </button>
        </ActionBar>
      )}
    </>
  )
}

/** 画面下に固定する操作ボタンの帯 */
function ActionBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white/95 px-4 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] backdrop-blur">
      <div className="mx-auto flex max-w-3xl gap-2">{children}</div>
    </div>
  )
}

function nextReviewText(card: CardState, now: Date): string {
  if (card.mastered) return '習得しました。この問題は復習に出なくなります。'
  const days = daysBetween(studyDay(now), card.dueDay)
  const when = days <= 0 ? '今日' : days === 1 ? '明日' : `${days}日後`
  return `次の復習は${when}（箱${card.box}・間隔${BOX_INTERVAL_DAYS[card.box]}日）`
}

function ResultPanel({ question, outcome, isLast, onNext }: { question: Question; outcome: Outcome; isLast: boolean; onNext: () => void }) {
  const [flagged, setFlagged] = useState<boolean | null>(null)

  useEffect(() => {
    void repo.getFlags().then((flags) => setFlagged(flags.some((f) => f.questionId === question.id)))
  }, [question.id])

  const toggleFlag = async () => {
    if (flagged === null) return
    if (flagged) await repo.removeFlag(question.id)
    else await repo.setFlag({ questionId: question.id, rev: question.meta.rev, flaggedAt: new Date().toISOString() })
    setFlagged(!flagged)
  }

  return (
    <>
      <section className="rounded-xl bg-white shadow-sm">
        <div className="space-y-4 p-4">
          {/* 正解したときは、上に残っている自分の答えがそのまま正解なので、くり返さない */}
          {outcome.result !== 'correct' && (
            <div>
              <h3 className="mb-1 text-xs font-bold text-slate-500">正解</h3>
              <CorrectAnswer question={question} />
            </div>
          )}
          <div>
            <h3 className="mb-1 text-xs font-bold text-slate-500">解説</h3>
            <p className="whitespace-pre-wrap text-base leading-relaxed">{question.explanation}</p>
          </div>
          {question.note && (
            <div className="rounded-lg bg-brand-50 p-3">
              <h3 className="mb-1 text-xs font-bold text-brand-800">関連メモ</h3>
              <p className="whitespace-pre-wrap text-sm leading-relaxed">{question.note}</p>
            </div>
          )}
          <p className="text-sm text-slate-500">{nextReviewText(outcome.card, new Date(outcome.card.lastAnsweredAt))}</p>
        </div>
      </section>

      <button
        type="button"
        onClick={() => void toggleFlag()}
        aria-pressed={flagged ?? false}
        className={`h-12 w-full rounded-lg border text-sm ${
          flagged ? 'border-amber-500 bg-amber-50 font-bold text-amber-900' : 'border-slate-300 bg-white text-slate-600'
        }`}
      >
        {flagged ? '疑義の印を付けました（押すと外す）' : 'この問題・解説はおかしい？ 疑義の印を付ける'}
      </button>

      <ActionBar>
        <button type="button" onClick={onNext} className="h-12 flex-1 rounded-lg bg-brand-700 font-bold text-white">
          {isLast ? '結果を見る' : '次の問題へ'}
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
}: {
  session: SessionState
  /** 問数を決めない出題か */
  endless: boolean
  /** まだ続きがあるとき、出題に戻る */
  onContinue: (() => void) | null
  onClose: () => void
}) {
  const correct = session.results.filter((r) => r === 'correct').length
  const answered = session.results.length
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
      </section>
      <section className={`rounded-xl bg-white p-4 shadow-sm ${answered === 0 ? 'hidden' : ''}`}>
        <ul className="divide-y divide-slate-100 text-sm">
          {session.results.map((result, i) => {
            const q = questionById.get(session.questionIds[i] ?? '')
            const m = RESULT_MARKS[result]
            return (
              <li key={i} className="flex gap-2 py-2">
                <span className={`w-5 shrink-0 text-center font-bold ${m.style}`}>{m.mark}</span>
                <span className="line-clamp-2">{q?.question ?? session.questionIds[i]}</span>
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
