import type { NumericInput as NumericInputValue, NumericMark } from '../domain/scoring'
import { DIRECTION_PAIRS } from '../domain/types'
import type { NumericValue } from '../domain/types'
import { AmountInput } from './AmountInput'

interface Props {
  /** 正解の定義（ラベル・単位・向きを問うかどうかだけ使う） */
  asks: NumericValue[]
  value: NumericInputValue[]
  onChange: (value: NumericInputValue[]) => void
  /** 採点後の表示。渡すと入力できなくなり、まちがえた欄を赤くする（asks と同じ順） */
  marks?: NumericMark[]
}

/** 数値問題の入力。向き（借方/貸方、益/損）を問う値には選択ボタンを出す */
export function NumericInput({ asks, value, onChange, marks }: Props) {
  const update = (index: number, patch: Partial<NumericInputValue>) => {
    onChange(asks.map((_, i) => ({ value: null, ...value[i], ...(i === index ? patch : {}) })))
  }

  return (
    <ul className="space-y-4">
      {asks.map((ask, index) => {
        const current = value[index] ?? { value: null }
        const mark = marks?.[index]
        const directionWrong = mark?.direction === 'wrong'
        return (
          <li key={ask.label}>
            <p className="mb-1 text-sm font-bold">{ask.label}</p>
            <div className="flex flex-wrap items-center gap-2">
              <AmountInput
                value={current.value}
                onChange={(v) => update(index, { value: v })}
                label={ask.label}
                className="w-36"
                readOnly={marks !== undefined}
                mark={mark?.value ?? null}
                placeholder={ask.unit === '円' ? '金額' : '数値'}
              />
              {ask.unit && <span className="text-sm text-slate-600">{ask.unit}</span>}
              {ask.direction && (
                <div
                  className={`ml-auto flex overflow-hidden rounded-lg ${directionWrong ? 'border-2 border-rose-500' : 'border border-slate-300'}`}
                  role="group"
                  aria-label={directionWrong ? `${ask.label}の向き（まちがい）` : `${ask.label}の向き`}
                >
                  {DIRECTION_PAIRS[ask.direction].map((direction) => {
                    const selected = current.direction === direction
                    return (
                      <button
                        key={direction}
                        type="button"
                        aria-pressed={selected}
                        disabled={marks !== undefined}
                        onClick={() => update(index, { direction })}
                        className={`h-12 min-w-14 px-3 text-sm ${
                          selected
                            ? directionWrong
                              ? 'bg-rose-600 font-bold text-white'
                              : 'bg-brand-700 font-bold text-white'
                            : directionWrong
                              ? 'bg-rose-50 text-rose-800'
                              : 'bg-white text-slate-700'
                        }`}
                      >
                        {direction}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
