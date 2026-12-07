// 本試験の大問で問題をしぼるための純粋ロジック。
// 第4問は、(1) 工業簿記の仕訳（12点）と (2) 原価計算の計算問題（16点）に分けて扱う。
// 問題データの examSection は 4 としか持っていないので、問題の形式（仕訳かどうか）で見分ける。
import type { ExamSection, Question, SetPart } from './types'

export type ExamPart = SetPart

/** 大問を見分けるのに使う、問題の項目 */
export interface PartSource {
  examSection: readonly ExamSection[]
  type: Question['type']
}

export interface ExamPartInfo {
  id: ExamPart
  name: string
  /** 本試験の配点 */
  points: number
  /** 何を問う大問か（ひとこと） */
  summary: string
  /**
   * 時間配分の目安（分）。90分のうち、見直しに5分を残す配分にしている（予備校などでよく勧められる配分を参考にした目安。
   * 決まりではないので、自分に合わせて変えてよい）
   */
  targetMinutes: number
}

/** 本試験の順 */
export const EXAM_PARTS: readonly ExamPartInfo[] = [
  { id: '1', name: '第1問', points: 20, summary: '商業簿記の仕訳', targetMinutes: 15 },
  { id: '2', name: '第2問', points: 20, summary: '連結・純資産など', targetMinutes: 20 },
  { id: '3', name: '第3問', points: 20, summary: '決算', targetMinutes: 25 },
  { id: '4-1', name: '第4問(1)', points: 12, summary: '工業簿記の仕訳', targetMinutes: 5 },
  { id: '4-2', name: '第4問(2)', points: 16, summary: '原価計算', targetMinutes: 10 },
  { id: '5', name: '第5問', points: 12, summary: '標準原価・CVP', targetMinutes: 10 },
]

/** その問題が、どの大問の練習になるか */
export function examPartsOf(q: PartSource): ExamPart[] {
  return q.examSection.map((section): ExamPart => {
    if (section === 4) return q.type === 'journal' ? '4-1' : '4-2'
    return String(section) as ExamPart
  })
}

/** 選んだ大問のどれかに当てはまるか。大問を選んでいなければ（未指定・空）、すべての問題が当てはまる */
export function matchesParts(q: PartSource, parts: readonly ExamPart[] | undefined): boolean {
  if (parts === undefined || parts.length === 0) return true
  return examPartsOf(q).some((p) => parts.includes(p))
}

/** 保存してあった値から、いまある大問だけを本試験の順に取り出す */
export function normalizeParts(parts: readonly string[] | undefined): ExamPart[] {
  if (parts === undefined) return []
  return EXAM_PARTS.filter((p) => parts.includes(p.id)).map((p) => p.id)
}

/** 画面に出す名前（例：「第3問・第4問(2)」）。本試験の順に並べる */
export function partNames(parts: readonly ExamPart[]): string {
  return EXAM_PARTS.filter((p) => parts.includes(p.id))
    .map((p) => p.name)
    .join('・')
}
