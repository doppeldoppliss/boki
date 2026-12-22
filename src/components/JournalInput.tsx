import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { formatAmount } from '../domain/amount'
import { isBlankLine, pressCross, undoCross } from '../domain/journalEdit'
import type { CrossUndo } from '../domain/journalEdit'
import { NO_ENTRY, journalTotals } from '../domain/scoring'
import type { JournalCorrections, JournalLineInput, JournalMarks, JournalResponse, LineCorrection } from '../domain/scoring'
import { AccountSheet } from './AccountSheet'
import { AmountInput } from './AmountInput'
import { TAP_TO_INPUT_CLASS, tapToInput, usesKeyboard } from './device'
import { keepFocus } from './keyLayers'

type Side = 'debit' | 'credit'

const SIDE_NAMES: Record<Side, string> = { debit: '借方', credit: '貸方' }
const SIDE_SHORT: Record<Side, string> = { debit: '（借）', credit: '（貸）' }

export const EMPTY_JOURNAL: JournalResponse = {
  debit: [{ account: null, amount: null }],
  credit: [{ account: null, amount: null }],
}

interface Props {
  /** 表示する順に並べた勘定科目の選択肢 */
  choices: string[]
  value: JournalResponse
  onChange: (value: JournalResponse) => void
  /** 片側に追加できる行数の上限 */
  maxRows: number
  /** 採点後の表示。渡すと入力できなくなり、まちがえた欄を赤く、合っている欄を緑にする */
  marks?: JournalMarks
  /** 採点後、まちがえた欄のすぐ下に出す正しい科目・金額と、足りない行 */
  corrections?: JournalCorrections
  /** 金額の欄で Enter を押し、もう埋める欄がないとき（「解答する」と同じにする）。解答できなかったときは false を返す。
   * submit：解答してよいか。PCの Enter は true、スマホのキーの「入力」は false（答えを欄に入れるだけ。docs/plan.md 6章65） */
  onComplete?: (submit: boolean) => boolean | void
  /**
   * 借方と貸方の合計を右上に出す（一問一答）。知らせるためだけで、色や警告は出さない。
   * 合わないまま解答したときに一度だけ確かめるのは PlayScreen（2026-12-08 本人の希望。docs/plan.md 6章42）。
   * 大問まるごと・模試の答案では使わない（本試験の画面に、この助けはないため）
   */
  balanceCheck?: boolean
  /** 問題を出したとき、借方1行目の科目を選ぶ欄を開いておく（一問一答。2026-12-08 本人の希望。docs/plan.md 6章43） */
  autoPick?: boolean
}

const isBlank = isBlankLine

function correctionText(fix: LineCorrection): string {
  if (fix.extra) return 'この行は不要'
  const parts = [fix.account, fix.amount !== undefined ? formatAmount(fix.amount) : undefined].filter((p) => p !== undefined)
  return `正：${parts.join('　')}`
}

/**
 * 仕訳の入力。スマホの縦画面でも、帳簿と同じく借方を左・貸方を右に並べる。
 * 置かれた枠が狭いとき（スマホ、模試の答案の列）は1行ぶんを「科目」「金額」の2段に、広いとき（PCの一問一答）は横1列にする。
 * 画面の幅ではなく枠の幅で決めるので、PCの模試の答案（左右2列の右側）でも科目名が切れない。
 * 採点後（marks あり）は、入力したときの行の並びのまま表示する。
 */
export function JournalInput({ choices, value, onChange, maxRows, marks, corrections, onComplete, balanceCheck = false, autoPick = false }: Props) {
  const marked = marks !== undefined
  // auto：問題を出したときに自動で開いた欄（画面はスクロールしない。問題文を上に残す）
  const [pickingState, setPicking] = useState<{ side: Side; index: number; auto?: boolean } | null>(() =>
    autoPick && marks === undefined && value.debit[0]?.account === null ? { side: 'debit', index: 0, auto: true } : null,
  )
  // 採点したら選ぶ欄は閉じる
  const picking = marked ? null : pickingState
  /** 「×」で金額だけ消した行（amount）・行ごと消した行（remove）と、消す前の中身（数秒だけ「元に戻す」を出す） */
  const [removed, setRemoved] = useState<(CrossUndo & { side: Side }) | null>(null)

  useEffect(() => {
    if (!removed) return
    const t = window.setTimeout(() => setRemoved(null), 6000)
    return () => window.clearTimeout(t)
  }, [removed])

  const updateLine = (side: Side, index: number, patch: Partial<JournalLineInput>) => {
    onChange({
      ...value,
      [side]: value[side].map((line, i) => (i === index ? { ...line, ...patch } : line)),
    })
  }
  /** 行を足したら、その行の科目を選ぶ欄をすぐ開く（もう1回押さなくてよいように。docs/plan.md 6章46） */
  // fill：行を足すのと同時に入れる金額（金額の欄で打った式の答え。別々に入れると、あとの onChange が先の答えを消してしまう）
  const addLine = (side: Side, fill?: { index: number; amount: number }) => {
    const lines = value[side].map((line, i) => (fill && i === fill.index ? { ...line, amount: fill.amount } : line))
    onChange({ ...value, [side]: [...lines, { account: null, amount: null }] })
    setPicking({ side, index: value[side].length })
  }
  /**
   * 選ぶ欄を閉じたあと、キーボードで続けられるようにカーソルを戻す（2026-12-09 実際に触った点検で、カーソルが消えていた）。
   * 金額がもう入っている行で科目を選び直したとき・何も選ばずに閉じたとき。PC（マウスのある端末）だけ。
   * スマホでは金額の欄に移すと数字のキーボードが出てしまうので、何もしない
   */
  const restoreFocus = (side: Side, index: number, to: 'amount' | 'account') => {
    if (!usesKeyboard()) return
    window.setTimeout(() => {
      if (to === 'amount') focusAmount(side, index)
      else root.current?.querySelector<HTMLButtonElement>(`button[aria-label^="${SIDE_NAMES[side]}${index + 1}行目の勘定科目"]`)?.focus()
    }, 0)
  }
  /**
   * 「×」（二段式。domain/journalEdit.ts）：科目と金額の両方が入っている行は金額だけを消し、それ以外は行ごと消す。
   * 空のまま残した行は答えに含めない（一問一答は採点の前に除き、空の行は採点にも影響しない）
   */
  const cross = (side: Side, index: number) => {
    setPicking(null)
    const result = pressCross(value[side], index, removed?.side === side ? removed : null)
    // 消したあとの欄を描いてから、PCでは金額の欄にカーソルを移す（「×」に残ると、続けて打った数字が入らず、Enter で行ごと消えた。
    // docs/plan.md 6章90）。スマホでは、キーが勝手に出るので移さない
    flushSync(() => {
      setRemoved(result.undo ? { ...result.undo, side } : null)
      onChange({ ...value, [side]: result.lines })
    })
    if (result.undo?.kind === 'amount' && usesKeyboard()) focusAmount(side, index)
  }
  const undoRemove = () => {
    if (!removed) return
    onChange({ ...value, [removed.side]: undoCross(value[removed.side], removed) })
    setRemoved(null)
  }

  // 模試の第1問のように仕訳の欄が画面に5つ並ぶと、同じ名前の欄がいくつもあるので、この仕訳の中だけで探す
  const root = useRef<HTMLDivElement>(null)
  const focusAmount = (side: Side, index: number) =>
    root.current?.querySelector<HTMLInputElement>(`input[aria-label="${SIDE_NAMES[side]}${index + 1}行目の金額"]`)?.focus()

  /**
   * 金額の欄で Enter を押したとき：次にまだ埋めていない欄へ進む（科目なら選ぶ欄を開き、金額なら移る）。
   * 埋める欄が残っていなければ onComplete（解答する）。空の行（2行目以降で何も入れていない行）は飛ばす。
   * 借方と貸方の合計が合っていないときは、解答しない（PlayScreen）。
   * complete が false（スマホのキーの「入力」）のときは、それを onComplete に伝える（一問一答は解答せず、欄を離れたままにしてキーを閉じる。docs/plan.md 6章65）
   */
  const goNext = (side: Side, index: number, complete: boolean) => {
    const fields: { side: Side; index: number; kind: 'account' | 'amount' }[] = []
    for (const s of ['debit', 'credit'] as const) {
      value[s].forEach((line, i) => {
        if (i > 0 && isBlank(line)) return
        fields.push({ side: s, index: i, kind: 'account' })
        // 「仕訳なし」の行は金額を入れない
        if (line.account !== NO_ENTRY) fields.push({ side: s, index: i, kind: 'amount' })
      })
    }
    const at = fields.findIndex((f) => f.side === side && f.index === index && f.kind === 'amount')
    const ordered = [...fields.slice(at + 1), ...fields.slice(0, Math.max(at, 0))]
    const next = ordered.find((f) => {
      const line = value[f.side][f.index]
      return f.kind === 'account' ? line?.account === null : line?.amount === null
    })
    if (!next) {
      // 解答できなかったとき（合計が合わないなど。PlayScreen）は、欄にカーソルを戻す（続けて直せるように）
      const focused = document.activeElement as HTMLElement | null
      focused?.blur()
      if (onComplete?.(complete) === false) focused?.focus({ preventScroll: true })
      return
    }
    if (next.kind === 'account') setPicking({ side: next.side, index: next.index })
    else focusAmount(next.side, next.index)
  }

  const pickingLine = picking ? value[picking.side][picking.index] : undefined
  // 借方・貸方の合計（知らせるだけ。合っていなくても色を変えない）
  const totals = marked || !balanceCheck ? null : journalTotals(value)

  return (
    // 枠の幅で並べ方を決める（@container）
    <div ref={root} className="@container">
      {totals && (
        <p className="mb-1 text-right text-xs text-slate-500 tabular-nums">
          借方 {formatAmount(totals.debit)} ／ 貸方 {formatAmount(totals.credit)}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2 @2xl:gap-4">
        {(['debit', 'credit'] as const).map((side) => (
          <section key={side} aria-label={SIDE_NAMES[side]} className="min-w-0">
            <h3 className={`mb-2 rounded py-1 text-center text-sm font-bold ${side === 'debit' ? 'bg-sky-100 text-sky-900' : 'bg-amber-100 text-amber-900'}`}>
              {SIDE_NAMES[side]}
            </h3>
            <ul className="space-y-2">
              {value[side].map((line, index) => {
                const mark = marks?.[side].lines[index]
                const fix = corrections?.[side].lines[index] ?? null
                const accountWrong = mark?.account === 'wrong'
                const accountOk = mark?.account === 'ok'
                const isPicking = picking?.side === side && picking.index === index
                // 1行しかなく、まだ何も入れていない行は、消しても同じなので「×」を出さない
                const removable = !marked && !(value[side].length === 1 && isBlank(line))
                return (
                  <li key={index} className={`rounded-lg p-1.5 ${side === 'debit' ? 'bg-sky-50' : 'bg-amber-50'}`}>
                    <div className="flex flex-col gap-1 @2xl:flex-row @2xl:items-center @2xl:gap-2">
                      {/* 科目名が長くても2行まで折り返して全部見せる。高さは固定して、左右の行の位置をそろえる */}
                      <button
                        type="button"
                        // 選んでいる最中の行をもう一度押すと、選ぶ欄を閉じる
                        onClick={() => setPicking(isPicking ? null : { side, index })}
                        disabled={marked}
                        aria-label={`${SIDE_NAMES[side]}${index + 1}行目の勘定科目：${line.account ?? '未選択'}${accountWrong ? '（まちがい）' : ''}`}
                        aria-expanded={marked ? undefined : isPicking}
                        className={`h-12 w-full rounded-lg px-2 text-left text-sm leading-tight @2xl:min-w-0 @2xl:flex-1 @2xl:px-3 @2xl:text-base ${
                          isPicking ? 'ring-2 ring-brand-600 ring-offset-1' : ''
                        } ${
                          accountWrong
                            ? `border-2 border-rose-500 bg-rose-50 ${line.account ? 'font-bold text-rose-800' : 'text-rose-500'}`
                            : accountOk
                              ? 'border-2 border-emerald-500 bg-emerald-50 text-emerald-900'
                              : line.account
                                ? 'border border-slate-300 bg-white'
                                : 'border border-dashed border-slate-400 bg-white text-slate-600'
                        }`}
                      >
                        <span className="line-clamp-3 text-xs min-[360px]:line-clamp-2 min-[360px]:text-sm @2xl:text-base">
                          {line.account ?? (marked ? '未選択' : '＋ 科目を選ぶ')}
                        </span>
                      </button>
                      {/* 行の余白や、出していない「×」の場所を押しても、金額の欄に入る（docs/plan.md 6章78） */}
                      <div className={`flex items-center gap-2 ${TAP_TO_INPUT_CLASS}`} {...tapToInput}>
                        {line.account === NO_ENTRY ? (
                          // 「仕訳なし」は科目だけで答える（金額の欄の代わりに、入れなくてよいことを出す。docs/plan.md 6章58）
                          <span className="flex h-12 w-0 flex-1 items-center px-2 text-xs text-slate-500 @2xl:w-28 @2xl:flex-none">金額は入れない</span>
                        ) : (
                          <AmountInput
                            value={line.amount}
                            onChange={(amount) => updateLine(side, index, { amount })}
                            label={`${SIDE_NAMES[side]}${index + 1}行目の金額`}
                            className="w-0 flex-1 px-2 @2xl:w-28 @2xl:flex-none @2xl:px-3"
                            readOnly={marked}
                            mark={mark?.amount ?? null}
                            enterKeyHint="next"
                            onEnter={(complete) => goNext(side, index, complete)}
                            {...(!marked && value[side].length < maxRows
                              ? { onAddLine: (amount?: number) => addLine(side, amount === undefined ? undefined : { index, amount }) }
                              : {})}
                          />
                        )}
                        {/* 採点後も幅を変えないよう、消すボタンの場所は空けたままにする。
                            金額の欄と押しまちがえないよう、間をあけて枠を付ける。Tab では飛ばす（答えの欄だけを順にたどれるように） */}
                        {removable ? (
                          <button
                            type="button"
                            onClick={() => cross(side, index)}
                            tabIndex={-1}
                            aria-label={`${SIDE_NAMES[side]}${index + 1}行目${line.account !== null && line.amount !== null ? 'の金額' : ''}を消す`}
                            className="h-10 w-9 shrink-0 rounded-lg border border-slate-300 bg-white/70 text-lg text-slate-500"
                          >
                            ×
                          </button>
                        ) : (
                          // 消せない行：場所だけ空ける（押せないボタンにすると、ここを押しても何も起きない。金額の欄に入るように、ただの余白にする）
                          <span aria-hidden="true" className="h-10 w-9 shrink-0" />
                        )}
                      </div>
                    </div>
                    {fix && <p className="mt-1 px-1 text-sm font-bold text-emerald-800">{correctionText(fix)}</p>}
                  </li>
                )
              })}
            </ul>
            {marks && marks[side].missing > 0 && (
              <div className="mt-2 rounded-lg border-2 border-dashed border-rose-500 bg-rose-50 px-2 py-2 text-sm text-rose-800">
                <p className="text-center font-bold">あと{marks[side].missing}行 足りない</p>
                {corrections && (
                  <ul className="mt-1 space-y-0.5 font-bold text-emerald-800">
                    {corrections[side].missingLines.map((l) => (
                      <li key={l.account}>
                        正：{SIDE_SHORT[side]}
                        {l.account}　{formatAmount(l.amount)}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {!marked && (value[side].length < maxRows || removed?.side === side) && (
              <div className="mt-2 flex flex-wrap items-center gap-x-3">
                {value[side].length < maxRows && (
                  <button type="button" onMouseDown={keepFocus} onClick={() => addLine(side)} className="h-10 px-1 text-sm font-bold text-brand-700">
                    ＋ 行を追加
                    {/* PCだけ、金額の欄から足すキーを小さく出す（docs/plan.md 6章53） */}
                    <kbd className="ml-2 hidden rounded border border-current/40 px-1 font-sans text-[11px] font-normal opacity-80 pointer-fine:inline">Shift＋↓</kbd>
                  </button>
                )}
                {/* 「×」で消した直後だけ、消した側に小さく出す（数秒で消える） */}
                {removed?.side === side && (
                  <button type="button" onMouseDown={keepFocus} onClick={undoRemove} className="h-10 px-1 text-sm text-slate-600 underline">
                    元に戻す
                  </button>
                )}
              </div>
            )}
          </section>
        ))}


        {corrections?.noEntry && (
          <p className="col-span-2 rounded-lg border-2 border-dashed border-rose-500 bg-rose-50 px-2 py-2 text-center text-sm font-bold text-emerald-800">
            正：仕訳なし（この取引は仕訳がいらない）
          </p>
        )}

        {/* 選ぶ欄は借方・貸方の下に、重ねずに開く（問題文を見ながら選べる） */}
        {picking && (
          <AccountSheet
            title={`${SIDE_NAMES[picking.side]}${picking.index + 1}行目の勘定科目を選ぶ`}
            scroll={!picking.auto}
            opened={picking}
            choices={choices}
            selected={pickingLine?.account ?? null}
            onSelect={(account) => {
              const { side, index } = picking
              if (account === NO_ENTRY) {
                // 金額は入れないので、カーソルは欄に戻さない（PCでは、そのまま Enter で解答できる）
                updateLine(side, index, { account, amount: null })
                setPicking(null)
                ;(document.activeElement as HTMLElement | null)?.blur()
                return
              }
              // 先に描き直す：「仕訳なし」から別の科目に変えたときは、金額の欄がここで初めて出る（docs/plan.md 6章90）
              flushSync(() => {
                updateLine(side, index, { account })
                setPicking(null)
              })
              // 押した操作の中で入力欄に移すと、スマホでも数字のキーボードが出る
              if (account !== null && (value[side][index]?.amount ?? null) === null) focusAmount(side, index)
              else restoreFocus(side, index, account !== null ? 'amount' : 'account')
            }}
            onClose={() => {
              const { side, index } = picking
              setPicking(null)
              restoreFocus(side, index, 'account')
            }}
          />
        )}
      </div>
    </div>
  )
}
