import { accounts } from '../data'
import { journalAccountKinds } from '../domain/accountKind'
import { directionText } from '../domain/direction'
import { formatAmount } from '../domain/amount'
import { NO_ENTRY, aggregateSide } from '../domain/scoring'
import type { JournalLineInput } from '../domain/scoring'
import type { Question, Revision2027 } from '../domain/types'

/** 2027年改定ラベルのバッジ */
export function RevisionBadge({ revision }: { revision: Revision2027 }) {
  if (revision === null) return null
  return (
    <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">
      {revision === 'removed2027' ? '2027年3月までは出題（4月から範囲外）' : '2027年3月まではこの処理（4月から変更）'}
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
  // 「仕訳なし」：正解（借方・貸方とも空）と、借方に「仕訳なし」を選んだ答え（金額がないので上の集計には入らない）
  if (d.length === 0 && c.length === 0 && (debit.length + credit.length === 0 || debit.some((l) => l.account === NO_ENTRY))) {
    d.push({ account: NO_ENTRY, amount: 0 })
  }
  const rows = Math.max(d.length, c.length, 1)
  const cell = (line: { account: string; amount: number } | undefined) =>
    line ? (
      <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-1.5">
        <span className="leading-snug">{line.account}</span>
        <span className="whitespace-nowrap tabular-nums">{line.account === NO_ENTRY ? '' : formatAmount(line.amount)}</span>
      </div>
    ) : (
      d.length === 0 && c.length === 0 && <span className="text-slate-500">（入力なし）</span>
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

function NumericList({ question }: { question: Extract<Question, { type: 'numeric' }> }) {
  return (
    <ul className="space-y-1 text-sm">
      {question.answer.values.map((v) => (
        <li key={v.label} className="flex flex-wrap items-baseline gap-x-2">
          <span>{v.label}</span>
          <span className="ml-auto tabular-nums">
            {formatAmount(v.value)}
            {v.unit ?? ''}
            {v.direction !== undefined && `（${directionText(v.label, v.direction)}）`}
          </span>
        </li>
      ))}
    </ul>
  )
}

const categoryByName = new Map(accounts.map((a) => [a.name, a.category]))

/**
 * 正解の仕訳に使われた科目の分類（資産・負債など）を小さく添える。採点後の解説の中だけで出す（解く前に出すと借方・貸方のヒントになる）。
 * 1つの分類で言い切れない科目（工業の原価の勘定、本支店、現金過不足、為替差損益など）には付けない（docs/plan.md 6章56）
 */
export function AccountKinds({ question }: { question: Question }) {
  if (question.type !== 'journal') return null
  const names = [...question.answer.debit, ...question.answer.credit].map((l) => l.account)
  const kinds = journalAccountKinds(names, (name) => categoryByName.get(name))
  if (kinds.length === 0) return null
  return (
    <p className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500">
      <span className="font-bold">科目の分類</span>
      {kinds.map((k) => (
        <span key={k.account}>
          {k.account}：{k.kind}
        </span>
      ))}
    </p>
  )
}

/** 正解を表示する */
export function CorrectAnswer({ question }: { question: Question }) {
  if (question.type === 'journal') return <JournalTable debit={question.answer.debit} credit={question.answer.credit} />
  if (question.type === 'numeric') return <NumericList question={question} />
  return <p className="text-sm font-bold">{question.answer.choice}</p>
}
