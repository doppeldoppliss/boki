import { useEffect, useRef, useState } from 'react'
import { formatAmount } from '../domain/amount'
import { unbalancedTotals } from '../domain/scoring'
import type { JournalCorrections, JournalLineInput, JournalMarks, JournalResponse, LineCorrection } from '../domain/scoring'
import { AccountSheet } from './AccountSheet'
import { AmountInput } from './AmountInput'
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
  /** 金額の欄で Enter を押し、もう埋める欄がないとき（「解答する」と同じにする） */
  onComplete?: () => void
  /**
   * 借方と貸方の合計を確かめて助ける（一問一答）。合わないあいだは知らせ、最後の Enter ですぐ解答せずに行を足す。
   * 大問まるごと・模試の答案では使わない（本試験の画面に、この助けはないため）
   */
  balanceCheck?: boolean
}

const isBlank = (line: JournalLineInput) => line.account === null && line.amount === null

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
export function JournalInput({ choices, value, onChange, maxRows, marks, corrections, onComplete, balanceCheck = false }: Props) {
  const marked = marks !== undefined
  const [pickingState, setPicking] = useState<{ side: Side; index: number } | null>(null)
  // 採点したら選ぶ欄は閉じる
  const picking = marked ? null : pickingState
  /** 「×」で中身を消した行（clear）・行ごと消した行（remove）と、消す前の中身（数秒だけ「元に戻す」を出す） */
  const [removed, setRemoved] = useState<{ kind: 'clear' | 'remove'; side: Side; index: number; line: JournalLineInput } | null>(null)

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
  const addLine = (side: Side) => {
    onChange({ ...value, [side]: [...value[side], { account: null, amount: null }] })
  }
  /**
   * 「×」：
   * - 金額を入れた行は、行は残したまま科目と金額だけを消す（行の数と位置は変えない）
   * - 金額のない行（空の行・科目だけの行）は、行ごと消す（その側に1行しかなければ空の行にする）
   * 空のまま残した行は答えに含めない（一問一答は採点の前に除き、空の行は採点にも影響しない）
   */
  const pressCross = (side: Side, index: number) => {
    setPicking(null)
    const line = value[side][index]
    if (!line) return
    if (line.amount !== null) {
      setRemoved({ kind: 'clear', side, index, line })
      updateLine(side, index, { account: null, amount: null })
      return
    }
    setRemoved(isBlank(line) ? null : { kind: 'remove', side, index, line })
    const rest = value[side].filter((_, i) => i !== index)
    onChange({ ...value, [side]: rest.length > 0 ? rest : [{ account: null, amount: null }] })
  }
  const undoRemove = () => {
    if (!removed) return
    const { kind, side, index, line } = removed
    const lines = value[side]
    if (kind === 'clear') {
      // 消したあとに同じ行へ入れ直していたら、上書きしない
      const now = lines[index]
      if (now && isBlank(now)) updateLine(side, index, line)
    } else {
      // 1行だけ残った空の行は、消した行で置きかえる
      const next = lines.length === 1 && lines[0] && isBlank(lines[0]) ? [line] : [...lines.slice(0, index), line, ...lines.slice(index)]
      onChange({ ...value, [side]: next })
    }
    setRemoved(null)
  }

  // 模試の第1問のように仕訳の欄が画面に5つ並ぶと、同じ名前の欄がいくつもあるので、この仕訳の中だけで探す
  const root = useRef<HTMLDivElement>(null)
  const focusAmount = (side: Side, index: number) =>
    root.current?.querySelector<HTMLInputElement>(`input[aria-label="${SIDE_NAMES[side]}${index + 1}行目の金額"]`)?.focus()

  /**
   * 金額の欄で Enter を押したとき：次にまだ埋めていない欄へ進む（科目なら選ぶ欄を開き、金額なら移る）。
   * 埋める欄が残っていなければ onComplete（解答する）。空の行（2行目以降で何も入れていない行）は飛ばす。
   * ただし借方と貸方の合計が合っていなければ、すぐには解答せず、合計の少ない側に行を足して科目を選ぶ欄を開く
   * （3行目の入れ忘れで採点されないように。足した行が空のままもう一度 Enter を押したら解答する。解答の前にも一度知らせる）
   */
  const goNext = (side: Side, index: number) => {
    const fields: { side: Side; index: number; kind: 'account' | 'amount' }[] = []
    for (const s of ['debit', 'credit'] as const) {
      value[s].forEach((line, i) => {
        if (i > 0 && isBlank(line)) return
        fields.push({ side: s, index: i, kind: 'account' }, { side: s, index: i, kind: 'amount' })
      })
    }
    const at = fields.findIndex((f) => f.side === side && f.index === index && f.kind === 'amount')
    const ordered = [...fields.slice(at + 1), ...fields.slice(0, Math.max(at, 0))]
    const next = ordered.find((f) => {
      const line = value[f.side][f.index]
      return f.kind === 'account' ? line?.account === null : line?.amount === null
    })
    const totals = balanceCheck ? unbalancedTotals(value) : null
    if (!next && totals) {
      const short: Side = totals.debit < totals.credit ? 'debit' : 'credit'
      const lines = value[short]
      if (lines.length < maxRows && !lines.some((line, i) => i > 0 && isBlank(line))) {
        addLine(short)
        setPicking({ side: short, index: lines.length })
        return
      }
    }
    if (!next) {
      ;(document.activeElement as HTMLElement | null)?.blur()
      onComplete?.()
      return
    }
    if (next.kind === 'account') setPicking({ side: next.side, index: next.index })
    else focusAmount(next.side, next.index)
  }

  const pickingLine = picking ? value[picking.side][picking.index] : undefined
  const unbalanced = marked || !balanceCheck ? null : unbalancedTotals(value)

  return (
    // 枠の幅で並べ方を決める（@container）
    <div ref={root} className="@container">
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
                      <div className="flex items-center gap-2">
                        <AmountInput
                          value={line.amount}
                          onChange={(amount) => updateLine(side, index, { amount })}
                          label={`${SIDE_NAMES[side]}${index + 1}行目の金額`}
                          className="w-0 flex-1 px-2 @2xl:w-28 @2xl:flex-none @2xl:px-3"
                          readOnly={marked}
                          mark={mark?.amount ?? null}
                          enterKeyHint="next"
                          onEnter={() => goNext(side, index)}
                        />
                        {/* 採点後も幅を変えないよう、消すボタンの場所は空けたままにする。
                            金額の欄と押しまちがえないよう、間をあけて枠を付ける。Tab では飛ばす（答えの欄だけを順にたどれるように） */}
                        <button
                          type="button"
                          onClick={() => pressCross(side, index)}
                          disabled={!removable}
                          tabIndex={-1}
                          aria-label={`${SIDE_NAMES[side]}${index + 1}行目${line.amount !== null ? 'の科目と金額' : ''}を消す`}
                          className={`h-10 w-9 shrink-0 rounded-lg border border-slate-300 bg-white/70 text-lg text-slate-500 ${removable ? '' : 'invisible'}`}
                        >
                          ×
                        </button>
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
            {!marked && value[side].length < maxRows && (
              <button type="button" onMouseDown={keepFocus} onClick={() => addLine(side)} className="mt-2 h-10 px-1 text-sm font-bold text-brand-700">
                ＋ 行を追加
              </button>
            )}
          </section>
        ))}

        {/* 借方と貸方の合計が合わないあいだは知らせる（行の入れ忘れ・金額の打ちまちがいに気づけるように） */}
        {unbalanced && (
          <p className="col-span-2 rounded-lg bg-amber-50 px-3 py-1.5 text-sm text-amber-900" role="status">
            合計が合っていません（借方 <span className="tabular-nums">{formatAmount(unbalanced.debit)}</span>・貸方{' '}
            <span className="tabular-nums">{formatAmount(unbalanced.credit)}</span>）
          </p>
        )}

        {removed && !marked && (
          <p className="col-span-2 flex items-center justify-between gap-2 rounded-lg bg-slate-800 px-3 py-1.5 text-sm text-white" role="status">
            {SIDE_NAMES[removed.side]}
            {removed.index + 1}行目（{removed.line.account ?? '科目なし'}）{removed.kind === 'clear' ? 'の中身' : ''}を消しました
            <button type="button" onClick={undoRemove} className="h-9 shrink-0 rounded-md bg-white px-3 font-bold text-slate-800">
              元に戻す
            </button>
          </p>
        )}

        {/* 選ぶ欄は借方・貸方の下に、重ねずに開く（問題文を見ながら選べる） */}
        {picking && (
          <AccountSheet
            title={`${SIDE_NAMES[picking.side]}${picking.index + 1}行目の勘定科目を選ぶ`}
            choices={choices}
            selected={pickingLine?.account ?? null}
            onSelect={(account) => {
              const { side, index } = picking
              updateLine(side, index, { account })
              setPicking(null)
              // 押した操作の中で入力欄に移すと、スマホでも数字のキーボードが出る
              if (account !== null && (value[side][index]?.amount ?? null) === null) focusAmount(side, index)
            }}
            onClose={() => setPicking(null)}
          />
        )}
      </div>
    </div>
  )
}
