// 仕訳の入力欄の行の「×」（消す）と「元に戻す」。画面から独立した純粋関数（docs/plan.md 6章52）
import type { JournalLineInput } from './scoring'

export const isBlankLine = (line: JournalLineInput): boolean => line.account === null && line.amount === null

/** 「×」で消したもの（数秒だけ「元に戻す」を出す）。amount＝金額だけ消した、remove＝行ごと消した */
export interface CrossUndo {
  kind: 'amount' | 'remove'
  index: number
  /** 消す前の行（金額だけ消したあとに行ごと消したときも、金額の入っていたもとの行） */
  line: JournalLineInput
}

/**
 * 「×」を押したとき（二段式。2026-12-09 本人の希望）：
 * - 科目と金額の両方が入っている行は、金額だけを消す（科目は残す。もう一度押すと行ごと消える）
 * - それ以外の行（科目だけ・金額だけ・空の行）は、行ごと消す（その側に1行しかなければ空の行にする）
 * previous は直前の「×」で消したもの。同じ行の金額を消した直後に行ごと消したときは、元に戻すと金額まで戻す
 */
export function pressCross(
  lines: readonly JournalLineInput[],
  index: number,
  previous: CrossUndo | null = null,
): { lines: JournalLineInput[]; undo: CrossUndo | null } {
  const line = lines[index]
  if (!line) return { lines: [...lines], undo: previous }
  if (line.account !== null && line.amount !== null) {
    return {
      lines: lines.map((l, i) => (i === index ? { ...l, amount: null } : l)),
      undo: { kind: 'amount', index, line },
    }
  }
  const original = previous?.kind === 'amount' && previous.index === index && previous.line.account === line.account ? previous.line : line
  const rest = lines.filter((_, i) => i !== index)
  return {
    lines: rest.length > 0 ? rest : [{ account: null, amount: null }],
    undo: isBlankLine(original) ? null : { kind: 'remove', index, line: original },
  }
}

/** 「元に戻す」。消したあとに同じ行へ入れ直していたら、その分は上書きしない */
export function undoCross(lines: readonly JournalLineInput[], undo: CrossUndo): JournalLineInput[] {
  const { kind, index, line } = undo
  if (kind === 'amount') {
    const now = lines[index]
    if (!now || now.amount !== null) return [...lines]
    return lines.map((l, i) => (i === index ? { account: l.account ?? line.account, amount: line.amount } : l))
  }
  // 1行だけ残った空の行は、消した行で置きかえる
  if (lines.length === 1 && lines[0] && isBlankLine(lines[0])) return [line]
  return [...lines.slice(0, index), line, ...lines.slice(index)]
}
