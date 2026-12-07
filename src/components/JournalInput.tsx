import { useState } from 'react'
import type { JournalLineInput, JournalMarks, JournalResponse } from '../domain/scoring'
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
  /** 採点後の表示。渡すと入力できなくなり、まちがえた欄を赤くする */
  marks?: JournalMarks
}

/**
 * 仕訳の入力。スマホの縦画面でも、帳簿と同じく借方を左・貸方を右に並べる。
 * スマホでは1行ぶんを「科目」「金額」の2段に、PC（md以上）では横1列にする。
 * 採点後（marks あり）は、入力したときの行の並びのまま表示する。
 */
export function JournalInput({ choices, value, onChange, maxRows, marks }: Props) {
  const marked = marks !== undefined
  const [pickingState, setPicking] = useState<{ side: Side; index: number } | null>(null)
  // 採点したら選ぶ欄は閉じる
  const picking = marked ? null : pickingState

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
    setPicking(null)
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
            {value[side].map((line, index) => {
              const mark = marks?.[side].lines[index]
              const accountWrong = mark?.account === 'wrong'
              const isPicking = picking?.side === side && picking.index === index
              return (
                <li
                  key={index}
                  className={`flex flex-col gap-1 rounded-lg p-1.5 md:flex-row md:items-center md:gap-2 ${side === 'debit' ? 'bg-sky-50' : 'bg-amber-50'}`}
                >
                  {/* 科目名が長くても2行まで折り返して全部見せる。高さは固定して、左右の行の位置をそろえる */}
                  <button
                    type="button"
                    // 選んでいる最中の行をもう一度押すと、選ぶ欄を閉じる
                    onClick={() => setPicking(isPicking ? null : { side, index })}
                    disabled={marked}
                    aria-label={`${SIDE_NAMES[side]}${index + 1}行目の勘定科目${accountWrong ? '（まちがい）' : ''}`}
                    aria-expanded={marked ? undefined : isPicking}
                    className={`h-12 w-full rounded-lg px-2 text-left text-sm leading-tight md:min-w-0 md:flex-1 md:px-3 md:text-base ${
                      isPicking ? 'ring-2 ring-brand-600 ring-offset-1' : ''
                    } ${
                      accountWrong
                        ? `border-2 border-rose-500 bg-rose-50 ${line.account ? 'font-bold text-rose-800' : 'text-rose-400'}`
                        : line.account
                          ? 'border border-slate-300 bg-white'
                          : 'border border-dashed border-slate-400 bg-white text-slate-400'
                    }`}
                  >
                    <span className="line-clamp-3 text-xs min-[360px]:line-clamp-2 min-[360px]:text-sm md:text-base">{line.account ?? (marked ? '未選択' : '科目を選ぶ')}</span>
                  </button>
                  <div className="flex items-center">
                    <AmountInput
                      value={line.amount}
                      onChange={(amount) => updateLine(side, index, { amount })}
                      label={`${SIDE_NAMES[side]}${index + 1}行目の金額`}
                      className="w-0 flex-1 px-2 md:w-28 md:flex-none md:px-3"
                      readOnly={marked}
                      mark={mark?.amount ?? null}
                    />
                    {/* 採点後も幅を変えないよう、消すボタンの場所は空けたままにする */}
                    <button
                      type="button"
                      onClick={() => removeLine(side, index)}
                      disabled={marked}
                      aria-label={`${SIDE_NAMES[side]}${index + 1}行目を消す`}
                      className={`ml-1 h-12 w-10 shrink-0 rounded-lg text-xl text-slate-500 ${marked ? 'invisible' : ''}`}
                    >
                      ×
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
          {marks && marks[side].missing > 0 && (
            <p className="mt-2 rounded-lg border-2 border-dashed border-rose-500 bg-rose-50 px-2 py-2 text-center text-sm font-bold text-rose-800">
              あと{marks[side].missing}行 足りない
            </p>
          )}
          {!marked && value[side].length < maxRows && (
            <button type="button" onClick={() => addLine(side)} className="mt-2 h-10 px-1 text-sm font-bold text-brand-700">
              ＋ 行を追加
            </button>
          )}
        </section>
      ))}

      {/* 選ぶ欄は借方・貸方の下に、重ねずに開く（問題文を見ながら選べる） */}
      {picking && (
        <AccountSheet
          title={`${SIDE_NAMES[picking.side]}${picking.index + 1}行目の勘定科目を選ぶ`}
          choices={choices}
          selected={pickingLine?.account ?? null}
          onSelect={(account) => {
            const { side, index } = picking
            updateLine(side, index, { account })
            setPicking(null)
            // 押した操作の中で入力欄に移すと、スマホでも数字のキーボードが出る
            if (account !== null && (value[side][index]?.amount ?? null) === null) {
              document.querySelector<HTMLInputElement>(`input[aria-label="${SIDE_NAMES[side]}${index + 1}行目の金額"]`)?.focus()
            }
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  )
}
