import { useEffect, useRef } from 'react'

interface Props {
  title: string
  choices: string[]
  selected: string | null
  onSelect: (account: string | null) => void
  onClose: () => void
}

/**
 * 勘定科目を選ぶ欄。仕訳の入力欄のすぐ下に開く（重ねて出さないので、問題文や資料を見ながら選べる）。
 * 開いたら、画面の外にはみ出さないところまでスクロールする。
 */
export function AccountSheet({ title, choices, selected, onSelect, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // 開いた欄が見えるところまでだけスクロールする（上の問題文はできるだけ画面に残す）。
  // キーボードでも選べるよう最初の科目にフォーカスを移すが、そのときに画面は飛ばさない
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    ref.current?.querySelector<HTMLButtonElement>('li button')?.focus({ preventScroll: true })
  }, [title])

  return (
    <div
      ref={ref}
      role="group"
      aria-label={title}
      className="col-span-2 scroll-mt-16 scroll-mb-24 rounded-xl border-2 border-brand-600 bg-white p-3 shadow-sm"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-slate-600">{title}</p>
        <button type="button" onClick={onClose} className="h-9 shrink-0 rounded-lg bg-slate-100 px-4 text-sm">
          閉じる
        </button>
      </div>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {choices.map((account) => (
          <li key={account}>
            <button
              type="button"
              onClick={() => onSelect(account)}
              className={`flex min-h-12 w-full items-center justify-center rounded-lg border px-2 py-2 text-center text-sm leading-tight ${
                account === selected ? 'border-brand-700 bg-brand-50 font-bold text-brand-800' : 'border-slate-300 bg-white'
              }`}
            >
              {account}
            </button>
          </li>
        ))}
      </ul>
      {selected !== null && (
        <button type="button" onClick={() => onSelect(null)} className="mt-2 h-10 px-1 text-sm text-slate-500">
          選択を消す
        </button>
      )}
    </div>
  )
}
