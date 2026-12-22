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
  /** 開くたびに変わる印。同じ行の欄をもう一度開いたとき（前の金額に戻って直してから Enter）も、カーソルを科目に移すため */
  opened?: unknown
}

/** 自動で開いた欄を見せるために動かす量の上限（px）。問題カードの上の余白と「商業簿記・論点・ID」の行ぶん */
const AUTO_SCROLL_MAX = 48

/**
 * 勘定科目を選ぶ欄。仕訳の入力欄のすぐ下に開く（重ねて出さないので、問題文や資料を見ながら選べる）。
 * 開いたら、画面の外にはみ出さないところまでスクロールする。
 * PCでは数字キー（1〜9）でも選べる（本試験のプルダウン＋キーボードの入力に近い速さで練習できるように）。
 */
export function AccountSheet({ title, choices, selected, onSelect, onClose, scroll = true, opened }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const latest = useRef({ choices, onSelect, onClose })
  latest.current = { choices, onSelect, onClose }

  useEffect(() => {
    // 選ぶ欄が2つ開いていても、キーはいちばん新しく開いた欄だけが受ける
    const layer = openLayer()
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !isTopLayer(layer)) return
      // Enter の押しっぱなしで、並びの先頭の科目を勝手に選ばない（docs/plan.md 6章90）
      if (e.key === 'Enter' && e.repeat) {
        e.preventDefault()
        return
      }
      const target = e.target as HTMLElement | null
      // Esc は、金額の欄に入力中でも閉じる
      if (e.key !== 'Escape' && target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      if (e.key === 'Escape') {
        // いちばん手前のこの欄だけを閉じる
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
    // 画面のショートカットより先に受ける
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      closeLayer(layer)
    }
  }, [])

  // 開いた欄が見えるところまでだけスクロールする（上の問題文はできるだけ画面に残す）。
  // キーボードでも選べるよう最初の科目にフォーカスを移すが、そのときに画面は飛ばさない
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (scroll) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    else {
      // 自動で開いた欄も、下の段が操作ボタンの帯に隠れるときだけ、少しだけ動かす（問題文は上に残る量まで。docs/plan.md 6章46）
      const bar = document.querySelector('[data-action-bar]')
      const limit = (bar?.getBoundingClientRect().top ?? window.innerHeight) - 8
      const over = el.getBoundingClientRect().bottom - limit
      if (over > 0) window.scrollBy({ top: Math.min(over, AUTO_SCROLL_MAX) })
    }
    el.querySelector<HTMLButtonElement>('li button')?.focus({ preventScroll: true })
  }, [title, opened])

  return (
    <div
      ref={ref}
      role="group"
      aria-label={title}
      data-account-picker
      // 狭い枠（スマホ）では少し詰めて、8つの科目（4段）が下の操作ボタンの帯に隠れにくくする（docs/plan.md 6章46）
      className="col-span-2 scroll-mt-28 scroll-mb-24 rounded-xl border-2 border-brand-600 bg-white p-2.5 shadow-sm @md:p-3"
    >
      <div className="mb-1.5 flex items-center justify-between gap-2 @md:mb-2">
        <p className="text-sm font-bold text-slate-600">{title}</p>
        <button type="button" onClick={onClose} className="h-8 shrink-0 rounded-lg bg-slate-100 px-4 text-sm @md:h-9">
          閉じる
        </button>
      </div>
      <ul className="grid grid-cols-2 gap-1.5 @md:grid-cols-4 @md:gap-2">
        {choices.map((account, i) => (
          <li key={account}>
            <button
              type="button"
              onClick={() => onSelect(account)}
              // キーボードで動かしたときの枠は、選んだ印（緑）とまちがえないよう灰色の点線にする（index.css。docs/plan.md 6章46）
              className={`relative flex min-h-11 w-full items-center justify-center rounded-lg border px-2 py-1.5 text-center text-sm leading-tight @md:min-h-12 @md:py-2 ${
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
