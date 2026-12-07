interface Props {
  /** 表示する順に並べた選択肢 */
  choices: string[]
  value: string | null
  onChange: (choice: string) => void
  /** 採点後の表示。正解の選択肢を渡すと選べなくなり、選んだ答えの正誤を色で示す */
  correct?: string
  /** PC（マウスで操作する端末）で、選ぶ数字キー（1〜8）を小さく出す */
  keyHints?: boolean
}

/** 選択肢の頭に付ける記号（本試験と同じく ア・イ・ウ・エ…） */
const LABELS = ['ア', 'イ', 'ウ', 'エ', 'オ', 'カ', 'キ', 'ク']

/** 択一問題の入力。選ぶとすぐ解答になる（画面側で onChange を採点につなぐ） */
export function ChoiceInput({ choices, value, onChange, correct, keyHints = false }: Props) {
  const marked = correct !== undefined
  return (
    <ul className="space-y-2" role="radiogroup">
      {choices.map((choice, i) => {
        const selected = value === choice
        let style = selected ? 'border-brand-700 bg-brand-50 font-bold text-brand-800' : 'border-slate-300 bg-white'
        let tag: { text: string; style: string } | null = null
        if (marked) {
          if (choice === correct) {
            style = 'border-2 border-emerald-600 bg-emerald-50 font-bold text-emerald-900'
            tag = { text: selected ? 'あなたの答え・正解' : '正解', style: 'bg-emerald-600' }
          } else if (selected) {
            style = 'border-2 border-rose-500 bg-rose-50 font-bold text-rose-800'
            tag = { text: 'あなたの答え', style: 'bg-rose-600' }
          } else {
            style = 'border-slate-200 bg-white text-slate-500'
          }
        }
        return (
          <li key={choice}>
            <button
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={marked}
              onClick={() => onChange(choice)}
              className={`flex min-h-12 w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-base leading-snug ${style}`}
            >
              <span
                aria-hidden
                className={`flex h-7 w-7 shrink-0 items-center justify-center self-start rounded text-sm font-bold ${marked && choice !== correct && !selected ? 'bg-slate-200 text-slate-500' : 'bg-slate-700 text-white'}`}
              >
                {LABELS[i] ?? i + 1}
              </span>
              <span className="flex-1 self-center">
                {/* 仕訳の形の選択肢（「（借）売掛金 800／（貸）売上 800」）は、借方と貸方を行に分けて、途中で折り返さないようにする */}
                {choice.startsWith('（借）') && choice.includes('／（貸）')
                  ? choice.split('／').map((side) => (
                      <span key={side} className="block">
                        {side}
                      </span>
                    ))
                  : choice}
              </span>
              {keyHints && i < 8 && (
                <kbd aria-hidden className="hidden shrink-0 rounded border border-slate-300 px-1 font-sans text-[11px] text-slate-500 pointer-fine:inline">
                  {i + 1}
                </kbd>
              )}
              {tag && <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-bold text-white ${tag.style}`}>{tag.text}</span>}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
