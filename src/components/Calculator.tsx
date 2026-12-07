import { useEffect, useState } from 'react'
import { type CalcKey, type CalcOp, displayOf, initialCalc, pressKey } from '../domain/calculator'

const OP_LABEL: Record<CalcOp, string> = { '+': '＋', '-': '−', '*': '×', '/': '÷' }

/** キーの並び（4列）。＝ は2段ぶんの高さ */
const KEYS: { key: CalcKey; label: string; tall?: boolean; tone?: 'op' | 'sub' }[] = [
  { key: 'C', label: 'C', tone: 'sub' },
  { key: 'BS', label: '⌫', tone: 'sub' },
  { key: '/', label: '÷', tone: 'op' },
  { key: '*', label: '×', tone: 'op' },
  { key: '7', label: '7' },
  { key: '8', label: '8' },
  { key: '9', label: '9' },
  { key: '-', label: '−', tone: 'op' },
  { key: '4', label: '4' },
  { key: '5', label: '5' },
  { key: '6', label: '6' },
  { key: '+', label: '＋', tone: 'op' },
  { key: '1', label: '1' },
  { key: '2', label: '2' },
  { key: '3', label: '3' },
  { key: '=', label: '＝', tall: true, tone: 'op' },
  { key: '0', label: '0' },
  { key: '00', label: '00' },
  { key: '.', label: '.' },
]

/** PCのキーボードから打つときの対応 */
function keyFromKeyboard(e: KeyboardEvent): CalcKey | null {
  if (/^[0-9]$/.test(e.key)) return e.key as CalcKey
  switch (e.key) {
    case '.':
    case '+':
    case '-':
    case '*':
    case '/':
    case '=':
      return e.key
    case 'Enter':
      return '='
    case 'Backspace':
      return 'BS'
    case 'Delete':
    case 'c':
    case 'C':
      return 'C'
    default:
      return null
  }
}

/** 解いている画面の見出しに置く「電卓」ボタン。押すと画面の下に電卓が出る。値は閉じても残る */
export function CalculatorButton() {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState(initialCalc)

  // 開いているあいだはページの下に余白を足し、電卓に隠れた答えの欄までスクロールできるようにする
  useEffect(() => {
    if (!open) return
    const before = document.body.style.paddingBottom
    document.body.style.paddingBottom = '24rem'
    return () => {
      document.body.style.paddingBottom = before
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      // 答えの入力欄に打っているときは、電卓に取らない
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      if (e.key === 'Escape') {
        setOpen(false)
        return
      }
      const key = keyFromKeyboard(e)
      if (key === null || e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      setState((s) => pressKey(s, key))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`h-10 shrink-0 rounded-lg border px-3 ${open ? 'border-brand-700 bg-brand-50 text-brand-800' : 'border-slate-300 bg-white text-brand-700'}`}
      >
        電卓
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="電卓"
          className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-md rounded-t-2xl border border-slate-200 bg-white p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgba(15,23,42,0.15)] md:bottom-4 md:rounded-2xl"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-bold text-slate-600">電卓</span>
            <button type="button" onClick={() => setOpen(false)} className="h-9 rounded-lg bg-slate-100 px-4 text-sm">
              閉じる
            </button>
          </div>
          <div className="mb-2 flex h-14 items-center justify-end gap-2 rounded-lg bg-slate-100 px-3">
            <span className="w-5 text-center text-lg text-slate-500" aria-label={state.op ? `演算 ${OP_LABEL[state.op]}` : undefined}>
              {state.op ? OP_LABEL[state.op] : ''}
            </span>
            <output aria-live="polite" className="min-w-0 flex-1 truncate text-right text-3xl font-bold tabular-nums text-slate-800">
              {displayOf(state)}
            </output>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {KEYS.map(({ key, label, tall, tone }) => (
              <button
                key={key}
                type="button"
                onClick={() => setState((s) => pressKey(s, key))}
                aria-label={key === 'BS' ? '1けた消す' : key === 'C' ? 'すべて消す' : undefined}
                className={`rounded-lg text-xl font-bold tabular-nums active:scale-95 ${tall ? 'row-span-2 h-full' : 'h-12'} ${
                  tone === 'op'
                    ? 'bg-brand-600 text-white'
                    : tone === 'sub'
                      ? 'bg-slate-200 text-slate-700'
                      : 'border border-slate-300 bg-white text-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  )
}
