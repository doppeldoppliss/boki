import { useState } from 'react'
import type { JournalLineInput, JournalResponse } from '../domain/scoring'
import { AccountSheet } from './AccountSheet'
import { AmountInput } from './AmountInput'

type Side = 'debit' | 'credit'

const SIDE_NAMES: Record<Side, string> = { debit: '借方', credit: '貸方' }

export const EMPTY_JOURNAL: JournalResponse = {
  debit: [{ account: null, amount: null }],
  credit: [{ account: null, amount: null }],
}

interface Props {
  /** 表示する順に並べた勘定科目の選択肢 */
  choices: string[]
  value: JournalResponse
  onChange: (value: JournalResponse) => void
  /** 片側に追加できる行数の上限 */
  maxRows: number
}

/**
 * 仕訳の入力。スマホの縦画面でも、帳簿と同じく借方を左・貸方を右に並べる。
 * スマホでは1行ぶんを「科目」「金額」の2段に、PC（md以上）では横1列にする。
 */
export function JournalInput({ choices, value, onChange, maxRows }: Props) {
  const [picking, setPicking] = useState<{ side: Side; index: number } | null>(null)

  const updateLine = (side: Side, index: number, patch: Partial<JournalLineInput>) => {
    onChange({
      ...value,
      [side]: value[side].map((line, i) => (i === index ? { ...line, ...patch } : line)),
    })
  }
  const addLine = (side: Side) => {
    onChange({ ...value, [side]: [...value[side], { account: null, amount: null }] })
  }
  const removeLine = (side: Side, index: number) => {
    const rest = value[side].filter((_, i) => i !== index)
    onChange({ ...value, [side]: rest.length > 0 ? rest : [{ account: null, amount: null }] })
  }

  const pickingLine = picking ? value[picking.side][picking.index] : undefined

  return (
    <div className="grid grid-cols-2 gap-2 md:gap-4">
      {(['debit', 'credit'] as const).map((side) => (
        <section key={side} aria-label={SIDE_NAMES[side]} className="min-w-0">
          <h3 className={`mb-2 rounded py-1 text-center text-sm font-bold ${side === 'debit' ? 'bg-sky-100 text-sky-900' : 'bg-amber-100 text-amber-900'}`}>
            {SIDE_NAMES[side]}
          </h3>
          <ul className="space-y-2">
            {value[side].map((line, index) => (
              <li
                key={index}
                className={`flex flex-col gap-1 rounded-lg p-1.5 md:flex-row md:items-center md:gap-2 ${side === 'debit' ? 'bg-sky-50' : 'bg-amber-50'}`}
              >
                {/* 科目名が長くても2行まで折り返して全部見せる。高さは固定して、左右の行の位置をそろえる */}
                <button
                  type="button"
                  onClick={() => setPicking({ side, index })}
                  aria-label={`${SIDE_NAMES[side]}${index + 1}行目の勘定科目`}
                  className={`h-12 w-full rounded-lg border px-2 text-left text-sm leading-tight md:min-w-0 md:flex-1 md:px-3 md:text-base ${
                    line.account ? 'border-slate-300 bg-white' : 'border-dashed border-slate-400 bg-white text-slate-400'
                  }`}
                >
                  <span className="line-clamp-2">{line.account ?? '科目を選ぶ'}</span>
                </button>
                <div className="flex items-center">
                  <AmountInput
                    value={line.amount}
                    onChange={(amount) => updateLine(side, index, { amount })}
                    label={`${SIDE_NAMES[side]}${index + 1}行目の金額`}
                    className="w-0 flex-1 px-2 md:w-28 md:flex-none md:px-3"
                  />
                  <button
                    type="button"
                    onClick={() => removeLine(side, index)}
                    aria-label={`${SIDE_NAMES[side]}${index + 1}行目を消す`}
                    className="h-12 w-8 shrink-0 text-xl text-slate-400"
                  >
                    ×
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {value[side].length < maxRows && (
            <button type="button" onClick={() => addLine(side)} className="mt-2 h-10 px-1 text-sm font-bold text-brand-700">
              ＋ 行を追加
            </button>
          )}
        </section>
      ))}

      {picking && (
        <AccountSheet
          title={`${SIDE_NAMES[picking.side]}の勘定科目を選ぶ`}
          choices={choices}
          selected={pickingLine?.account ?? null}
          onSelect={(account) => {
            updateLine(picking.side, picking.index, { account })
            setPicking(null)
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  )
}
