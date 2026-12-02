import type { NumericInput as NumericInputValue } from '../domain/scoring'
import { DIRECTION_PAIRS } from '../domain/types'
import type { NumericValue } from '../domain/types'
import { AmountInput } from './AmountInput'

interface Props {
  /** 正解の定義（ラベル・単位・向きを問うかどうかだけ使う） */
  asks: NumericValue[]
  value: NumericInputValue[]
  onChange: (value: NumericInputValue[]) => void
}

/** 数値問題の入力。向き（借方/貸方、益/損）を問う値には選択ボタンを出す */
export function NumericInput({ asks, value, onChange }: Props) {
  const update = (index: number, patch: Partial<NumericInputValue>) => {
    onChange(asks.map((_, i) => ({ value: null, ...value[i], ...(i === index ? patch : {}) })))
  }

  return (
    <ul className="space-y-4">
      {asks.map((ask, index) => {
        const current = value[index] ?? { value: null }
        return (
          <li key={ask.label}>
            <p className="mb-1 text-sm font-bold">{ask.label}</p>
            <div className="flex flex-wrap items-center gap-2">
              <AmountInput
                value={current.value}
                onChange={(v) => update(index, { value: v })}
                label={ask.label}
                className="w-36"
              />
              {ask.unit && <span className="text-sm text-slate-600">{ask.unit}</span>}
              {ask.direction && (
                <div className="ml-auto flex overflow-hidden rounded-lg border border-slate-300" role="group" aria-label={`${ask.label}の向き`}>
                  {DIRECTION_PAIRS[ask.direction].map((direction) => (
                    <button
                      key={direction}
                      type="button"
                      aria-pressed={current.direction === direction}
                      onClick={() => update(index, { direction })}
                      className={`h-12 min-w-14 px-3 text-sm ${
                        current.direction === direction ? 'bg-brand-700 font-bold text-white' : 'bg-white text-slate-700'
                      }`}
                    >
                      {direction}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
