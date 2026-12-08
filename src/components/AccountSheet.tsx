import { useEffect, useRef } from 'react'
import { closeLayer, isTopLayer, openLayer } from './keyLayers'

interface Props {
  title: string
  choices: string[]
  selected: string | null
  onSelect: (account: string | null) => void
  onClose: () => void
  /** 開いたとき、欄が見えるところまでスクロールする（問題を出したときに自動で開いた欄ではしない） */
  scroll?: boolean
}

/**
 * 勘定科目を選ぶ欄。仕訳の入力欄のすぐ下に開く（重ねて出さないので、問題文や資料を見ながら選べる）。
 * 開いたら、画面の外にはみ出さないところまでスクロールする。
 * PCでは数字キー（1〜9）でも選べる（本試験のプルダウン＋キーボードの入力に近い速さで練習できるように）。
 */
export function AccountSheet({ title, choices, selected, onSelect, onClose, scroll = true }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const latest = useRef({ choices, onSelect, onClose })
  latest.current = { choices, onSelect, onClose }

  useEffect(() => {
    // 選ぶ欄が2つ開いていても、キーはいちばん新しく開いた欄だけが受ける
    const layer = openLayer()
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !isTopLayer(layer)) return
      const target = e.target as HTMLElement | null
      // Esc は、金額の欄に入力中でも閉じる
      if (e.key !== 'Escape' && target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      if (e.key === 'Escape') {
        // いちばん手前のこの欄だけを閉じる（電卓などは閉じない）
        e.preventDefault()
        e.stopPropagation()
        latest.current.onClose()
        return
      }
      if (/^[1-9]$/.test(e.key)) {
        const account = latest.current.choices[Number(e.key) - 1]
        if (account === undefined) return
        e.preventDefault()
        e.stopPropagation()
        latest.current.onSelect(account)
      }
    }
    // 電卓や画面のショートカットより先に受ける
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      closeLayer(layer)
    }
  }, [])

  // 開いた欄が見えるところまでだけスクロールする（上の問題文はできるだけ画面に残す）。
  // キーボードでも選べるよう最初の科目にフォーカスを移すが、そのときに画面は飛ばさない
  useEffect(() => {
    if (scroll) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    ref.current?.querySelector<HTMLButtonElement>('li button')?.focus({ preventScroll: true })
  }, [title])

  return (
    <div
      ref={ref}
      role="group"
      aria-label={title}
      data-account-picker
      className="col-span-2 scroll-mt-28 scroll-mb-24 rounded-xl border-2 border-brand-600 bg-white p-3 shadow-sm"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-slate-600">{title}</p>
        <button type="button" onClick={onClose} className="h-9 shrink-0 rounded-lg bg-slate-100 px-4 text-sm">
          閉じる
        </button>
      </div>
      <ul className="grid grid-cols-2 gap-2 @md:grid-cols-4">
        {choices.map((account, i) => (
          <li key={account}>
            <button
              type="button"
              onClick={() => onSelect(account)}
              className={`relative flex min-h-12 w-full items-center justify-center rounded-lg border px-2 py-2 text-center text-sm leading-tight ${
                account === selected ? 'border-brand-700 bg-brand-50 font-bold text-brand-800' : 'border-slate-300 bg-white'
              }`}
            >
              {/* PC（マウスで操作する端末）では、押す数字キーを小さく出す */}
              {i < 9 && (
                <span aria-hidden className="absolute top-0.5 left-1 hidden text-[10px] text-slate-500 pointer-fine:inline">
                  {i + 1}
                </span>
              )}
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
