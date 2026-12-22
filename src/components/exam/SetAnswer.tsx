import { useMemo, useRef, useState } from 'react'
import { formatAmount } from '../../domain/amount'
import { choiceOrder } from '../../domain/examFlow'
import { journalCorrections, markJournal, markNumeric, scoreQuestion } from '../../domain/scoring'
import type { JournalResponse, NumericInput as NumericInputValue, NumericMark, QuestionResponse } from '../../domain/scoring'
import { directionText } from '../../domain/direction'
import { DIRECTION_PAIRS } from '../../domain/types'
import type { Direction, ExamSet, NumericValue, SetQuestion } from '../../domain/types'
import type { ReactNode } from 'react'
import { JournalTable } from '../AnswerView'
import { AmountInput } from '../AmountInput'
import { ChoiceInput } from '../ChoiceInput'
import { OPEN_AMOUNT_SELECTOR } from '../device'
import { DirectionLabel } from '../DirectionLabel'
import { DIRECTION_HINT_CLASS, DIRECTION_HINT_TEXT, DIRECTION_KEY_CLASS, focusDirection, onDirectionKey } from '../directionKeys'
import { EMPTY_JOURNAL, JournalInput } from '../JournalInput'

const MAX_ROWS = 4

interface Props {
  set: ExamSet
  responses: Readonly<Record<string, QuestionResponse>>
  onChange: (questionId: string, response: QuestionResponse) => void
  /** 選択肢の並びを決める（受験ごとに同じ並び） */
  attemptUid: string
  /** 採点後の表示（入力できなくし、まちがえた欄を赤くして正解を出す） */
  review?: boolean
}

/** 答案の中で、次に埋める欄の候補（金額・数値の欄と、科目を選ぶボタン） */
// 向きのボタン（data-direction）も、金額の欄のあとの欄として Enter でたどる（docs/plan.md 6章53）
const FIELD_SELECTOR = `${OPEN_AMOUNT_SELECTOR}, button[aria-label*="勘定科目："]:not(:disabled), [data-direction]`

function isEmptyField(el: HTMLElement): boolean {
  if (el.hasAttribute('data-direction')) return el.querySelector('button[aria-pressed="true"]') === null
  return el instanceof HTMLInputElement ? el.value === '' : (el.getAttribute('aria-label') ?? '').includes('勘定科目：未選択')
}

/**
 * from（欄、または問いのまとまり）より後ろで、まだ埋めていない最初の欄へ移る（Enter で次の欄へ進むため）。
 * 科目を選ぶボタンなら押して選ぶ欄を開き、金額の欄ならフォーカスを移す。埋める欄がもうなければ、フォーカスを外す
 */
function focusNextField(root: HTMLElement | null, from: Element | null): void {
  if (!root) return
  const fields = [...root.querySelectorAll<HTMLElement>(FIELD_SELECTOR)]
  let at = -1
  fields.forEach((el, i) => {
    if (from && (el === from || from.contains(el) || el.contains(from))) at = i
  })
  const next = fields.slice(at + 1).find(isEmptyField)
  if (!next) {
    ;(document.activeElement as HTMLElement | null)?.blur()
    return
  }
  // 上の時計の帯に隠れないよう、欄のまとまりをまん中あたりまで動かす
  next.closest('[data-unit]')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  if (next instanceof HTMLInputElement) next.focus({ preventScroll: true })
  else if (next.hasAttribute('data-direction')) focusDirection(next)
  else if (next.getAttribute('aria-expanded') === 'true') {
    // 選ぶ欄がもう開いている（前の問いに戻って直したあと）：押すと閉じてしまうので、開いている欄の科目へ移る（docs/plan.md 6章90）
    next.closest('[data-unit]')?.querySelector<HTMLElement>('[data-account-picker] li button')?.focus({ preventScroll: true })
  } else next.click()
}

function numericValues(response: QuestionResponse | undefined, count: number): NumericInputValue[] {
  const values = response?.type === 'numeric' ? response.values : []
  return Array.from({ length: count }, (_, i) => values[i] ?? { value: null })
}

/** 答案の1欄（科目名・△・金額・向き）。採点後は、まちがえた欄の下に正解を出す */
function ValueRow({
  unit,
  label,
  ask,
  minus = false,
  current,
  onChange,
  mark,
  explain,
  onEnter,
}: {
  /** 答案の欄を指す印（「問いのID#番号」）。提出前の「この欄へ」・見直しの「落とした欄」から移るのに使う */
  unit: string
  label: string
  ask: NumericValue
  minus?: boolean
  current: NumericInputValue
  onChange: (patch: Partial<NumericInputValue>) => void
  mark?: NumericMark
  /** 見直しで、まちがえた欄のすぐ下に開ける解説 */
  explain?: ReactNode
  /** 金額の欄で Enter を押したとき（次の欄へ進む） */
  onEnter?: () => void
}) {
  const review = mark !== undefined
  const wrong = mark !== undefined && (mark.value === 'wrong' || mark.direction === 'wrong')
  const ok = review && !wrong
  return (
    <div className="scroll-mt-40 py-1.5" data-unit={unit}>
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 text-sm leading-snug">
          {ok && (
            <span className="mr-1 font-bold text-emerald-700" aria-label="正解">
              ○
            </span>
          )}
          {label}
        </span>
        {minus && <span className="text-sm text-slate-500">△</span>}
        <AmountInput
          value={current.value}
          onChange={(v) => onChange({ value: v })}
          label={label}
          className="w-36"
          readOnly={review}
          mark={mark?.value ?? null}
          placeholder={ask.unit === '円' || ask.unit === undefined ? '金額' : '数値'}
          enterKeyHint="next"
          {...(onEnter ? { onEnter } : {})}
        />
        {ask.unit !== undefined && ask.unit !== '円' && <span className="w-6 text-xs text-slate-600">{ask.unit}</span>}
      </div>
      {ask.direction !== undefined && (
        <div className="mt-1 flex flex-row-reverse items-center gap-2">
          <div
            className={`peer group flex overflow-hidden rounded-lg ${mark?.direction === 'wrong' ? 'border-2 border-rose-500' : 'border border-slate-300'}`}
            role="group"
            data-direction-buttons=""
            aria-label={`${label}の向き`}
            {...(review ? {} : { 'data-direction': '' })}
          >
            {DIRECTION_PAIRS[ask.direction].map((d, keyIndex) => (
              <button
                key={d}
                type="button"
                aria-pressed={current.direction === d}
                disabled={review}
                onClick={() => onChange({ direction: d })}
                onKeyDown={(e) => onDirectionKey(e, DIRECTION_PAIRS[ask.direction as Direction], d, (v) => onChange({ direction: v }), onEnter)}
                className={`relative h-10 min-w-14 px-3 text-sm ${current.direction === d ? 'bg-brand-700 font-bold text-white' : 'bg-white text-slate-700'}`}
              >
                {!review && <kbd className={DIRECTION_KEY_CLASS}>{keyIndex + 1}</kbd>}
                <DirectionLabel label={ask.label} direction={d} />
              </button>
            ))}
          </div>
          <span className={DIRECTION_HINT_CLASS}>{DIRECTION_HINT_TEXT}</span>
        </div>
      )}
      {wrong && (
        <p className="mt-1 text-right text-sm font-bold text-emerald-700">
          正解 {minus ? '△ ' : ''}
          {formatAmount(ask.value)}
          {ask.unit !== undefined && ask.unit !== '円' ? ask.unit : ''}
          {ask.direction !== undefined ? `（${directionText(ask.label, ask.direction)}）` : ''}
        </p>
      )}
      {wrong && explain}
    </div>
  )
}

/** 見直しで、まちがえた欄のすぐ下に開ける解説（その問いの解説と関連メモ） */
function InlineExplanation({ q }: { q: SetQuestion }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-1 text-right">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="h-9 px-1 text-sm font-bold text-brand-700">
        {open ? '解説を閉じる' : '解説を見る'}
      </button>
      {open && (
        <div className="rounded-lg bg-brand-50 p-3 text-left text-sm leading-relaxed">
          <p className="whitespace-pre-wrap">{q.explanation}</p>
          {q.note !== '' && <p className="mt-1 whitespace-pre-wrap text-slate-600">{q.note}</p>}
        </div>
      )}
    </div>
  )
}

/** 大問セットの答案（様式の空欄と、様式にない問い） */
export function SetAnswer({ set, responses, onChange, attemptUid, review = false }: Props) {
  /** 様式に出てくる欄（「問いのID#番号」） */
  const onSheet = useMemo(() => {
    const ids = new Set<string>()
    for (const r of set.sheet?.rows ?? []) if ('blank' in r) ids.add(r.blank)
    return ids
  }, [set])
  const questionById = useMemo(() => new Map(set.questions.map((q) => [q.id, q])), [set])
  // Enter で次の欄へ進む（本試験の画面の Tab と同じように、答案の欄を上から順にたどる）
  const root = useRef<HTMLDivElement>(null)
  const nextFromActive = () => focusNextField(root.current, document.activeElement)

  const updateValue = (q: Extract<SetQuestion, { type: 'numeric' }>, index: number, patch: Partial<NumericInputValue>) => {
    const values = numericValues(responses[q.id], q.answer.values.length).map((v, i) => (i === index ? { ...v, ...patch } : v))
    onChange(q.id, { type: 'numeric', values })
  }
  const marksOf = (q: Extract<SetQuestion, { type: 'numeric' }>): NumericMark[] | undefined => {
    if (!review) return undefined
    return markNumeric(q.answer, { values: numericValues(responses[q.id], q.answer.values.length) })
  }

  /** 様式にない問い（仕訳・択一・様式にない数値の欄） */
  const loose = set.questions.filter(
    (q) => q.type !== 'numeric' || q.answer.values.some((_, i) => !onSheet.has(`${q.id}#${i}`)),
  )

  return (
    <div ref={root} className="space-y-5">
      {set.sheet && (
        <section className="rounded-lg border border-slate-300 bg-white px-3 py-2">
          <h3 className="border-b border-slate-200 pb-1 text-center font-bold">{set.sheet.title}</h3>
          <div className="divide-y divide-slate-100">
            {set.sheet.rows.map((row, i) => {
              if ('heading' in row) {
                return (
                  <p key={i} className="pb-1 pt-3 text-sm font-bold text-slate-700">
                    {row.heading}
                  </p>
                )
              }
              if ('fixed' in row) {
                return (
                  <div key={i} className="flex items-center gap-2 py-2 text-sm">
                    <span className="min-w-0 flex-1">{row.label}</span>
                    <span className="w-36 pr-3 text-right tabular-nums text-slate-500">
                      {row.minus ? '△ ' : ''}
                      {formatAmount(row.fixed)}
                    </span>
                  </div>
                )
              }
              const [qid, index] = row.blank.split('#') as [string, string]
              const q = questionById.get(qid)
              if (!q || q.type !== 'numeric') return null
              const i2 = Number(index)
              const ask = q.answer.values[i2]
              if (!ask) return null
              return (
                <ValueRow
                  key={i}
                  unit={row.blank}
                  explain={<InlineExplanation q={q} />}
                  label={row.label}
                  ask={ask}
                  minus={row.minus ?? false}
                  current={numericValues(responses[q.id], q.answer.values.length)[i2] ?? { value: null }}
                  onChange={(patch) => updateValue(q, i2, patch)}
                  onEnter={nextFromActive}
                  {...(review ? { mark: marksOf(q)?.[i2] as NumericMark } : {})}
                />
              )
            })}
          </div>
        </section>
      )}

      {loose.map((q) => (
        <section
          key={q.id}
          className="scroll-mt-40 rounded-lg border border-slate-200 bg-white p-3"
          {...(q.type !== 'numeric' ? { 'data-unit': `${q.id}#0` } : {})}
        >
          {/* 問いの番号（「問1」「(1)」など）は問いの文に書く */}
          <p className="mb-2 whitespace-pre-wrap leading-relaxed">{q.question}</p>
          {q.type === 'numeric' &&
            q.answer.values.map((ask, i) =>
              onSheet.has(`${q.id}#${i}`) ? null : (
                <ValueRow
                  key={ask.label}
                  unit={`${q.id}#${i}`}
                  explain={<InlineExplanation q={q} />}
                  label={ask.label}
                  ask={ask}
                  current={numericValues(responses[q.id], q.answer.values.length)[i] ?? { value: null }}
                  onChange={(patch) => updateValue(q, i, patch)}
                  onEnter={nextFromActive}
                  {...(review ? { mark: marksOf(q)?.[i] as NumericMark } : {})}
                />
              ),
            )}
          {q.type === 'journal' && (
            <JournalQuestionInput
              q={q}
              response={responses[q.id]}
              onChange={(r) => onChange(q.id, r)}
              attemptUid={attemptUid}
              review={review}
              // この仕訳の欄を埋め終えたら、次の問いの欄へ
              onComplete={() => focusNextField(root.current, root.current?.querySelector(`[data-unit="${CSS.escape(`${q.id}#0`)}"]`) ?? null)}
            />
          )}
          {q.type === 'choice' && (
            <ChoiceInput
              choices={choiceOrder(q.choices, attemptUid, q.id)}
              value={responses[q.id]?.type === 'choice' ? (responses[q.id] as { choice: string | null }).choice : null}
              onChange={(choice) => onChange(q.id, { type: 'choice', choice })}
              {...(review ? { correct: q.answer.choice } : {})}
            />
          )}
          {review && q.type !== 'numeric' && looseWrong(q, responses[q.id]) && <InlineExplanation q={q} />}
        </section>
      ))}
    </div>
  )
}

/** 仕訳・択一の問いをまちがえたか（見直しで解説ボタンを出すため） */
function looseWrong(q: SetQuestion, response: QuestionResponse | undefined): boolean {
  if (!response || response.type !== q.type) return true
  return !scoreQuestion(q, response).correct
}

function JournalQuestionInput({
  q,
  response,
  onChange,
  attemptUid,
  review,
  onComplete,
}: {
  q: Extract<SetQuestion, { type: 'journal' }>
  response: QuestionResponse | undefined
  onChange: (r: QuestionResponse) => void
  attemptUid: string
  review: boolean
  onComplete: () => void
}) {
  const choices = useMemo(() => choiceOrder(q.choices, attemptUid, q.id), [q, attemptUid])
  const value: JournalResponse = response?.type === 'journal' ? response : EMPTY_JOURNAL
  const maxRows = Math.max(MAX_ROWS, q.answer.debit.length, q.answer.credit.length)
  return (
    <div className="space-y-3">
      <JournalInput
        choices={choices}
        value={value}
        onChange={(v) => onChange({ type: 'journal', ...v })}
        maxRows={maxRows}
        onComplete={onComplete}
        {...(review ? { marks: markJournal(q.answer, value), corrections: journalCorrections(q.answer, value) } : {})}
      />
      {review && (
        <div>
          <p className="mb-1 text-sm font-bold text-emerald-700">正解</p>
          <JournalTable debit={q.answer.debit} credit={q.answer.credit} />
        </div>
      )}
    </div>
  )
}

/** 採点後の解説：問いごとの解説、作問用の仕訳、大問全体の解き方 */
export function SetExplanation({ set }: { set: ExamSet }) {
  // 題名が「（作問用）」で始まる仕訳は、validate の計算し直しのためだけのもの（本支店の試算表の合算など）なので出さない
  const workings = (set.workings ?? []).filter((w) => !w.title.startsWith('（作問用）'))
  return (
    <div className="space-y-4">
      <section className="rounded-lg bg-white p-3">
        <h3 className="mb-2 font-bold">解き方</h3>
        <p className="whitespace-pre-wrap text-sm leading-relaxed">{set.explanation}</p>
      </section>
      <section className="rounded-lg bg-white p-3">
        <h3 className="mb-2 font-bold">欄ごとの解説</h3>
        <ol className="space-y-3">
          {set.questions.map((q) => (
            <li key={q.id} className="text-sm leading-relaxed">
              <p className="font-bold">
                {q.type === 'numeric' ? q.answer.values.map((v) => v.label).join('・') : (q.question.split('\n')[0] ?? '')}
              </p>
              <p className="whitespace-pre-wrap">{q.explanation}</p>
              {q.note !== '' && <p className="mt-1 whitespace-pre-wrap text-slate-500">{q.note}</p>}
            </li>
          ))}
        </ol>
      </section>
      {workings.length > 0 && (
        <section className="rounded-lg bg-white p-3">
          <h3 className="mb-2 font-bold">整理の仕訳</h3>
          <ol className="space-y-3">
            {workings.map((w, i) => (
              <li key={i}>
                <p className="mb-1 text-sm font-bold">{w.title}</p>
                <JournalTable debit={w.entry.debit} credit={w.entry.credit} />
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  )
}
