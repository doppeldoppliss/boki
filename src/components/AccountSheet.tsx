import { useEffect } from 'react'

interface Props {
  title: string
  choices: string[]
  selected: string | null
  onSelect: (account: string | null) => void
  onClose: () => void
}

/** 勘定科目を選ぶシート。スマホでは下から出て、PCでは中央に出る */
export function AccountSheet({ title, choices, selected, onSelect, onClose }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center md:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="閉じる" className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <div className="relative max-h-dvh w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-xl md:rounded-2xl">
        <p className="mb-3 text-sm font-bold text-slate-600">{title}</p>
        <ul className="grid grid-cols-2 gap-2">
          {choices.map((account, i) => (
            <li key={account}>
              <button
                type="button"
                autoFocus={i === 0}
                onClick={() => onSelect(account)}
                className={`flex min-h-12 w-full items-center justify-center rounded-lg border px-2 py-2 text-center text-sm leading-tight ${
                  account === selected
                    ? 'border-brand-700 bg-brand-50 font-bold text-brand-800'
                    : 'border-slate-300 bg-white'
                }`}
              >
                {account}
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => onSelect(null)} className="h-11 rounded-lg text-sm text-slate-500">
            選択を消す
          </button>
          <button type="button" onClick={onClose} className="h-11 rounded-lg bg-slate-100 text-sm">
            閉じる
          </button>
        </div>
      </div>
    </div>
  )
}
