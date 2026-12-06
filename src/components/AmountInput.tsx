import { useEffect, useState } from 'react'
import { formatAmount, hasNonIntegerMark, parseAmount } from '../domain/amount'
import type { Mark } from '../domain/scoring'

interface Props {
  value: number | null
  onChange: (value: number | null) => void
  label: string
  className?: string
  /** 採点後の表示。入力できなくし、mark が 'wrong' なら赤くする */
  readOnly?: boolean
  mark?: Mark
  /** 入力前に薄く出す案内。金額でない数値（％・個・時間など）の欄で変える */
  placeholder?: string
}

/** 金額の入力欄。数字キーボードを出し、3桁区切りで表示する */
export function AmountInput({ value, onChange, label, className = '', readOnly = false, mark = null, placeholder = '金額' }: Props) {
  const wrong = mark === 'wrong'
  // 小数点・マイナスを打ったときの知らせ（数秒で消える）
  const [notice, setNotice] = useState(false)
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(false), 2500)
    return () => clearTimeout(timer)
  }, [notice])
  return (
    <>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        enterKeyHint="done"
        aria-label={wrong ? `${label}（まちがい）` : label}
        aria-invalid={wrong || undefined}
        placeholder={readOnly ? '未入力' : placeholder}
        readOnly={readOnly}
        tabIndex={readOnly ? -1 : undefined}
        value={value === null ? '' : formatAmount(value)}
        onChange={(e) => {
          if (hasNonIntegerMark(e.target.value)) {
            setNotice(true)
            return
          }
          onChange(parseAmount(e.target.value))
        }}
        className={`h-12 min-w-0 rounded-lg px-3 text-right text-base tabular-nums outline-none ${
          wrong
            ? 'border-2 border-rose-500 bg-rose-50 font-bold text-rose-800 placeholder:font-normal placeholder:text-rose-400'
            : 'border border-slate-300 bg-white'
        } ${readOnly ? '' : 'focus:border-brand-600 focus:ring-2 focus:ring-brand-100'} ${className}`}
      />
      {notice && (
        <span role="alert" className="fixed inset-x-4 bottom-28 z-30 mx-auto max-w-sm rounded-lg bg-slate-800 px-3 py-2 text-center text-sm text-white shadow-lg">
          答えはすべて0以上の整数です。小数点やマイナスは入れられません。
        </span>
      )}
    </>
  )
}
