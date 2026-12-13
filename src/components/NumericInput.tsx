import { useEffect } from 'react'
import { formatAmount } from '../domain/amount'
import type { NumericInput as NumericInputValue, NumericMark } from '../domain/scoring'
import { directionText } from '../domain/direction'
import { DIRECTION_PAIRS } from '../domain/types'
import type { Direction, NumericValue } from '../domain/types'
import { AmountInput } from './AmountInput'
import { TAP_TO_INPUT_CLASS, tapToInput, usesKeyboard } from './device'
import { DIRECTION_HINT_CLASS, DIRECTION_HINT_TEXT, DIRECTION_KEY_CLASS, focusDirection, onDirectionKey } from './directionKeys'
import { DirectionLabel } from './DirectionLabel'

interface Props {
  /** 正解の定義（ラベル・単位・向きを問うかどうかだけ使う） */
  asks: NumericValue[]
  value: NumericInputValue[]
  onChange: (value: NumericInputValue[]) => void
  /** 採点後の表示。渡すと入力できなくなり、まちがえた欄を赤くする（asks と同じ順） */
  marks?: NumericMark[]
  /**
   * 最後の欄で Enter を押したとき（「解答する」と同じにする）。解答できなかったときは false を返す。
   * submit：解答してよいか。PCの Enter は true、スマホのキーの「入力」は false（答えを欄に入れるだけ。docs/plan.md 6章65）
   */
  onComplete?: (submit: boolean) => boolean | void
  /**
   * 問題を出したとき、最初の欄にカーソルを置く（一問一答。docs/plan.md 6章43）。
   * PC（マウスのある端末）だけ。スマホでは数字のキーボードが問題文を隠すので、押すまで出さない
   */
  autoFocus?: boolean
}

/** 数値問題の入力。向き（借方/貸方、益/損）を問う値には選択ボタンを出す */
export function NumericInput({ asks, value, onChange, marks, onComplete, autoFocus = false }: Props) {
  const first = asks[0]?.label
  useEffect(() => {
    if (!autoFocus || marks !== undefined || first === undefined) return
    if (!usesKeyboard()) return
    document.querySelector<HTMLInputElement>(`input[aria-label="${first}"]`)?.focus({ preventScroll: true })
    // 問題を出したときだけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /**
   * Enter で次のまだ入れていない欄へ（値の欄、向きを問う値はそのあとに向きのボタン。docs/plan.md 6章53）。
   * 残っていなければ onComplete。complete が false（スマホのキーの「入力」）のときは、それを onComplete に伝える（一問一答は解答せず、欄を離れたままにしてキーを閉じる。docs/plan.md 6章65）
   */
  const goNext = (index: number, kind: 'value' | 'direction', complete = true) => {
    const fields: { index: number; kind: 'value' | 'direction' }[] = []
    asks.forEach((ask, i) => {
      fields.push({ index: i, kind: 'value' })
      if (ask.direction) fields.push({ index: i, kind: 'direction' })
    })
    const at = fields.findIndex((f) => f.index === index && f.kind === kind)
    const next = [...fields.slice(at + 1), ...fields.slice(0, Math.max(at, 0))].find((f) =>
      f.kind === 'value' ? (value[f.index]?.value ?? null) === null : value[f.index]?.direction === undefined,
    )
    const label = next === undefined ? undefined : asks[next.index]?.label
    if (next === undefined || label === undefined) {
      // 解答できなかったときは、欄にカーソルを戻す（続けて直せるように）
      const at = document.activeElement as HTMLElement | null
      at?.blur()
      if (onComplete?.(complete) === false) at?.focus({ preventScroll: true })
      return
    }
    if (next.kind === 'value') document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)?.focus()
    else focusDirection(document.querySelector(`[role="group"][aria-label="${label}の向き"]`))
  }

  const update = (index: number, patch: Partial<NumericInputValue>) => {
    onChange(asks.map((_, i) => ({ value: null, ...value[i], ...(i === index ? patch : {}) })))
  }

  return (
    <ul className="space-y-4">
      {asks.map((ask, index) => {
        const current = value[index] ?? { value: null }
        const mark = marks?.[index]
        const directionWrong = mark?.direction === 'wrong'
        return (
          // 見出し・単位・行の余白を押しても、数値の欄に入る（docs/plan.md 6章78）
          <li key={ask.label} className={TAP_TO_INPUT_CLASS} {...tapToInput}>
            <p className="mb-1 text-sm font-bold">{ask.label}</p>
            <div className="flex flex-wrap items-center gap-2">
              <AmountInput
                value={current.value}
                onChange={(v) => update(index, { value: v })}
                label={ask.label}
                className="w-36"
                readOnly={marks !== undefined}
                mark={mark?.value ?? null}
                placeholder={ask.unit === '円' ? '金額' : '数値'}
                enterKeyHint={asks.length > 1 ? 'next' : 'done'}
                onEnter={(complete) => goNext(index, 'value', complete)}
              />
              {ask.unit && <span className="text-sm text-slate-600">{ask.unit}</span>}
              {/*
                案内（1・2 で選んで次へ）は、ボタンの下に重ねて出し、並びを動かさない。横に足すと、クリックで押したとき
                （押し下げた瞬間にフォーカスが入って案内が出る）ボタンがずれて、離した所がボタンの外になり、1回では選べなかった
              */}
              {ask.direction && (
                // 向きのボタンのまわり（案内の文字など）を押しても、数値の欄には入らない
                <div className="relative ml-auto" data-own-tap="">
                  <div
                    className={`peer group flex overflow-hidden rounded-lg ${directionWrong ? 'border-2 border-rose-500' : 'border border-slate-300'}`}
                    role="group"
                    data-direction-buttons=""
                    aria-label={directionWrong ? `${ask.label}の向き（まちがい）` : `${ask.label}の向き`}
                  >
                    {DIRECTION_PAIRS[ask.direction].map((direction, keyIndex) => {
                      const selected = current.direction === direction
                      return (
                        <button
                          key={direction}
                          type="button"
                          aria-pressed={selected}
                          disabled={marks !== undefined}
                          onClick={() => update(index, { direction })}
                          onKeyDown={(e) =>
                            onDirectionKey(e, DIRECTION_PAIRS[ask.direction as Direction], direction, (d) => update(index, { direction: d }), () =>
                              goNext(index, 'direction'),
                            )
                          }
                          className={`relative h-12 min-w-14 px-3 text-sm ${
                            selected
                              ? directionWrong
                                ? 'bg-rose-600 font-bold text-white'
                                : 'bg-brand-700 font-bold text-white'
                              : directionWrong
                                ? 'bg-rose-50 text-rose-800'
                                : 'bg-white text-slate-700'
                          }`}
                        >
                          {marks === undefined && <kbd className={DIRECTION_KEY_CLASS}>{keyIndex + 1}</kbd>}
                          <DirectionLabel label={ask.label} direction={direction} />
                        </button>
                      )
                    })}
                  </div>
                <span className={`absolute top-full right-0 mt-0.5 whitespace-nowrap ${DIRECTION_HINT_CLASS}`}>{DIRECTION_HINT_TEXT}</span>
                </div>
              )}
            </div>
            {/* 採点後、まちがえた欄のすぐ下に正解を出す（下の「正解」の表と見比べなくてよいように） */}
            {mark && (mark.value === 'wrong' || mark.direction === 'wrong') && (
              <p className="mt-1 text-sm font-bold text-emerald-800">
                正：{formatAmount(ask.value)}
                {ask.unit && ask.unit !== '円' ? ask.unit : ''}
                {ask.direction ? `（${directionText(ask.label, ask.direction)}）` : ''}
              </p>
            )}
          </li>
        )
      })}
    </ul>
  )
}
