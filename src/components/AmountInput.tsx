import { formatAmount, parseAmount } from '../domain/amount'

interface Props {
  value: number | null
  onChange: (value: number | null) => void
  label: string
  className?: string
}

/** 金額の入力欄。数字キーボードを出し、3桁区切りで表示する */
export function AmountInput({ value, onChange, label, className = '' }: Props) {
  return (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      enterKeyHint="done"
      aria-label={label}
      placeholder="金額"
      value={value === null ? '' : formatAmount(value)}
      onChange={(e) => onChange(parseAmount(e.target.value))}
      className={`h-12 min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-right text-base tabular-nums outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100 ${className}`}
    />
  )
}
