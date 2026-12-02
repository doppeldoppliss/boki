import { formatAmount } from '../domain/amount'
import { aggregateSide } from '../domain/scoring'
import type { JournalLineInput, NumericInput, QuestionResponse } from '../domain/scoring'
import type { Question, Revision2027 } from '../domain/types'

/** 2027年改定ラベルのバッジ */
export function RevisionBadge({ revision }: { revision: Revision2027 }) {
  if (revision === null) return null
  return (
    <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">
      {revision === 'removed2027' ? '2027年度から出題されない' : '2027年度から処理が変わる'}
    </span>
  )
}

function lines(side: readonly JournalLineInput[]): { account: string; amount: number }[] {
  return [...aggregateSide(side)].map(([account, amount]) => ({ account, amount }))
}

/** 仕訳を「借方｜貸方」の表で表示する */
export function JournalTable({ debit, credit }: { debit: readonly JournalLineInput[]; credit: readonly JournalLineInput[] }) {
  const d = lines(debit)
  const c = lines(credit)
  const rows = Math.max(d.length, c.length, 1)
  const cell = (line: { account: string; amount: number } | undefined) =>
    line ? (
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span>{line.account}</span>
        <span className="ml-auto tabular-nums">{formatAmount(line.amount)}</span>
      </div>
    ) : (
      d.length === 0 && c.length === 0 && <span className="text-slate-400">（入力なし）</span>
    )
  return (
    <table className="w-full table-fixed border-collapse text-sm">
      <thead>
        <tr>
          <th className="w-1/2 border border-slate-300 bg-sky-50 py-1 font-bold text-sky-900">借方</th>
          <th className="w-1/2 border border-slate-300 bg-amber-50 py-1 font-bold text-amber-900">貸方</th>
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: rows }, (_, i) => (
          <tr key={i}>
            <td className="border border-slate-300 px-2 py-1.5 align-top">{cell(d[i])}</td>
            <td className="border border-slate-300 px-2 py-1.5 align-top">{i === 0 || c[i] ? cell(c[i]) : null}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function NumericList({ question, given, parts }: { question: Extract<Question, { type: 'numeric' }>; given?: NumericInput[]; parts?: boolean[] }) {
  return (
    <ul className="space-y-1 text-sm">
      {question.answer.values.map((v, i) => {
        const g = given?.[i]
        const shown = given ? g?.value ?? null : v.value
        const direction = given ? g?.direction ?? null : v.direction ?? null
        return (
          <li key={v.label} className="flex flex-wrap items-baseline gap-x-2">
            {given && parts && (
              <span className={parts[i] ? 'font-bold text-emerald-700' : 'font-bold text-rose-700'}>{parts[i] ? '○' : '×'}</span>
            )}
            <span>{v.label}</span>
            <span className="ml-auto tabular-nums">
              {shown === null ? '（未入力）' : `${formatAmount(shown)}${v.unit ?? ''}`}
              {v.direction !== undefined && `（${direction ?? '向き未選択'}）`}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** 正解を表示する */
export function CorrectAnswer({ question }: { question: Question }) {
  if (question.type === 'journal') return <JournalTable debit={question.answer.debit} credit={question.answer.credit} />
  if (question.type === 'numeric') return <NumericList question={question} />
  return <p className="text-sm font-bold">{question.answer.choice}</p>
}

/** 自分の答えを表示する */
export function GivenAnswer({ question, response, parts }: { question: Question; response: QuestionResponse; parts?: boolean[] }) {
  if (question.type === 'journal' && response.type === 'journal') {
    return <JournalTable debit={response.debit} credit={response.credit} />
  }
  if (question.type === 'numeric' && response.type === 'numeric') {
    return <NumericList question={question} given={response.values} {...(parts ? { parts } : {})} />
  }
  if (response.type === 'choice') return <p className="text-sm">{response.choice ?? '（未選択）'}</p>
  return null
}
