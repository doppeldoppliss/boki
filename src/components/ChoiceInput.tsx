interface Props {
  /** 表示する順に並べた選択肢 */
  choices: string[]
  value: string | null
  onChange: (choice: string) => void
}

/** 択一問題の入力 */
export function ChoiceInput({ choices, value, onChange }: Props) {
  return (
    <ul className="space-y-2" role="radiogroup">
      {choices.map((choice) => (
        <li key={choice}>
          <button
            type="button"
            role="radio"
            aria-checked={value === choice}
            onClick={() => onChange(choice)}
            className={`flex min-h-12 w-full items-center rounded-lg border px-3 py-2 text-left text-base leading-snug ${
              value === choice ? 'border-brand-700 bg-brand-50 font-bold text-brand-800' : 'border-slate-300 bg-white'
            }`}
          >
            {choice}
          </button>
        </li>
      ))}
    </ul>
  )
}
