import { useEffect, useMemo, useRef, useState } from 'react'
import { annotateExplanation, type ExplainedQuestion, type NumberSourceKind } from '../domain/explainNumbers'
import { keepFocus } from './keyLayers'

const KIND_LABEL: Record<NumberSourceKind, string> = { formula: '解説の式', question: '問題文', answer: '正解' }

interface OpenNote {
  /** 「何文目-何かけら目」 */
  id: string
  /** 注釈を出す高さ（解説の枠の上からの px） */
  top: number
  /** 押して開いた（外を押すまで出したまま）。false はマウスを合わせているあいだだけ */
  pinned: boolean
}

/**
 * 解説を1文ずつ行に分けて出す（揺れる車内でも、どの式を読んでいたか見失いにくくする）。
 * 数字には、問題文・正解・解説の式のどこに同じ数字があるかの注釈を付ける（docs/plan.md 6章80）。
 * ふだんは点線の下線だけで、押したとき（PCはマウスを合わせたとき）にその行のすぐ下に出す。データは変えない
 */
export function Explanation({ question, className = 'text-base' }: { question: ExplainedQuestion; className?: string }) {
  const sentences = useMemo(() => annotateExplanation(question), [question])
  const box = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState<OpenNote | null>(null)
  const pinned = open?.pinned ?? false

  // 押して開いた注釈は、数字と注釈のほかを押したら閉じる
  useEffect(() => {
    if (!pinned) return
    const close = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('[data-number-note]')) return
      setOpen(null)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [pinned])

  const show = (id: string, el: HTMLElement, pin: boolean) => {
    const frame = box.current
    if (!frame) return
    setOpen({ id, top: el.getBoundingClientRect().bottom - frame.getBoundingClientRect().top + 4, pinned: pin })
  }

  const [si, pi] = open ? open.id.split('-').map(Number) : []
  const shown = si === undefined || pi === undefined ? undefined : sentences[si]?.[pi]

  return (
    <div ref={box} className="relative">
      <div className="space-y-1.5">
        {sentences.map((parts, i) => (
          <p key={i} className={`whitespace-pre-wrap leading-relaxed ${className}`}>
            {parts.map((part, j) => {
              if (part.sources.length === 0) return part.text
              const id = `${i}-${j}`
              const isOpen = open?.id === id
              return (
                // button は行の中で箱になり、押しやすくする上下の余白が行の間を広げるので、span にする。
                // Tab では止まらない（キーボードの Enter＝次の問題へ、の流れを変えない）
                <span
                  key={j}
                  role="button"
                  data-number-note=""
                  aria-expanded={isOpen}
                  onMouseDown={keepFocus}
                  onClick={(e) => (isOpen && open.pinned ? setOpen(null) : show(id, e.currentTarget, true))}
                  onPointerEnter={(e) => {
                    if (e.pointerType === 'mouse' && !pinned) show(id, e.currentTarget, false)
                  }}
                  onPointerLeave={(e) => {
                    if (e.pointerType === 'mouse' && !pinned) setOpen(null)
                  }}
                  className={`cursor-help rounded-sm py-1 underline decoration-slate-400 decoration-dotted underline-offset-4 [-webkit-tap-highlight-color:transparent] ${
                    isOpen ? 'bg-amber-100' : ''
                  }`}
                >
                  {part.text}
                </span>
              )
            })}
          </p>
        ))}
      </div>
      {open && shown && shown.sources.length > 0 && (
        <div
          data-number-note=""
          role="note"
          className={`absolute inset-x-0 z-10 rounded-lg border border-slate-300 bg-white p-2.5 text-xs leading-relaxed text-slate-700 shadow-lg ${
            open.pinned ? '' : 'pointer-events-none'
          }`}
          style={{ top: open.top }}
        >
          <p className="font-bold text-slate-900">{shown.text} と同じ数字</p>
          <ul className="mt-1 space-y-0.5">
            {shown.sources.map((s, k) => (
              <li key={k} className="flex gap-2">
                <span className="w-14 shrink-0 text-slate-500">{KIND_LABEL[s.kind]}</span>
                <span className="min-w-0">{s.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
