// 解説に出てくる数字と「同じ数字がどこにあるか」をたどる（docs/plan.md 6章80）。純粋関数。問題データは変えない。
// たどる先は3つ：問題文・資料の中の同じ数字、正解の金額、解説の中の式（「…＝」の答え）。
// 意味を読み取っているのではなく、数と単位が同じ所を探しているだけなので、画面では「同じ数字」として出す。
// たどれない数字（式を書かずに出した途中の数など）には何も付けない。
import type { ChoiceAnswer, JournalAnswer, NumericAnswer } from './types'

export type NumberSourceKind = 'question' | 'answer' | 'formula'

export interface NumberSource {
  kind: NumberSourceKind
  /** question：その数字を含む句／answer：正解のどの欄か／formula：解説の中の式 */
  text: string
}

/** 解説の文のひとかけら。sources が空なら、ふつうの文字 */
export interface ExplainPart {
  text: string
  sources: NumberSource[]
}

/** 一問一答の問題（Question）がこの形を満たす */
export type ExplainedQuestion = {
  question: string
  context?: string
  explanation: string
} & ({ type: 'journal'; answer: JournalAnswer } | { type: 'numeric'; answer: NumericAnswer } | { type: 'choice'; answer: ChoiceAnswer })

/** 1つの数字に出す候補の上限（同じ数字が問題文に何か所もあるとき） */
const MAX_PER_KIND = 3
/** 句が長いときに、数字の左・右に残す字数 */
const QUOTE_LEFT = 24
const QUOTE_RIGHT = 12
const FORMULA_LEFT = 48
/** 表の行の見出し（「材料：」）と見なす長さ、見出しと句のあいだをそのまま出す長さ */
const ROW_HEAD = 10
const ROW_GAP = 8

// 「X2年」「第1問」「#101」「2/3」の数字は拾わない
const NUMBER = /(?<![0-9A-Za-zＸ第#＃.,/／])(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?(?![0-9,/／XＸ])/g
const UNIT = /^(?:円|％|%|か月|ヶ月|カ月|時間|kWh|kW|kg|km|個|年|株|日|ドル|回|枚|台|本|人|倍|点|名|件|口|箱)/
const OPERATOR = /[×÷＋−]/

interface Token {
  start: number
  /** 単位の終わりまで */
  end: number
  value: number
  unit: string
}

function normalizeUnit(unit: string): string {
  if (unit === '%') return '％'
  if (unit === 'ヶ月' || unit === 'カ月') return 'か月'
  return unit
}

/** 文の中の数字（単位つき）。日付・「3分の1」・「1級品」のような、量でない数字は入れない */
function tokens(text: string): Token[] {
  const out: Token[] = []
  for (const m of text.matchAll(NUMBER)) {
    const start = m.index
    const numberEnd = start + m[0].length
    const rest = text.slice(numberEnd, numberEnd + 4)
    if (/^(?:月|級|分の|つ)/.test(rest)) continue // 4月、1級品、3分の1、2つ
    if (text.slice(Math.max(0, start - 2), start) === '分の') continue // 3分の1 の「1」
    const unit = UNIT.exec(rest)?.[0] ?? ''
    if (unit === '日' && text[start - 1] === '月') continue // 4月1日
    if (unit === '年' && /^年(?:度|[0-9])/.test(rest)) continue // 1年度、2027年3月
    if (m[0] === '1' && unit !== '円') continue // 「1個あたり」「1時間あたり」の 1
    out.push({ start, end: numberEnd + unit.length, value: Number(m[0].replace(/,/g, '')), unit: normalizeUnit(unit) })
  }
  return out
}

/** 単位が同じか。単位のない数（式の中の「6,000」など）は、3けた以上のときだけ「円」と同じに見る */
function sameUnit(a: Token, b: { unit: string }): boolean {
  if (a.unit === b.unit) return true
  const bare = a.unit === '' ? b.unit : b.unit === '' ? a.unit : null
  return bare === '円' && a.value >= 100
}

const OPENERS = '（(「'
const CLOSERS = '）)」'
/** 句の切れ目。［資料］のような見出しのかっこも切れ目にする */
const BREAKS = '、。\n［］'
const INDENT = /^[ 　]+/

/** 閉じかっこの位置から、組になる開きかっこの位置を返す。なければ -1 */
function openerOf(text: string, close: number): number {
  let depth = 0
  for (let i = close; i >= 0; i--) {
    if (CLOSERS.includes(text.charAt(i))) depth++
    else if (OPENERS.includes(text.charAt(i)) && --depth === 0) return i
  }
  return -1
}

/**
 * 資料は1行20字ほどで折り返し、続きの行を字下げしてある。字下げのある改行は、句の切れ目にしない。
 * ただし、字下げした行が「1月：120個、5,400円」のように自分の見出しで始まるときは、表の1行なので切れ目にする
 */
function isSoftWrap(text: string, newline: number): boolean {
  const lineEnd = text.indexOf('\n', newline + 1)
  const line = text.slice(newline + 1, lineEnd < 0 ? text.length : lineEnd)
  if (!INDENT.test(line)) return false
  const colon = line.replace(INDENT, '').indexOf('：')
  return colon < 1 || colon > ROW_HEAD
}

function joinWraps(text: string): string {
  return text.replace(/\n[ 　]*/g, '')
}

/**
 * 数字の左側を、句の切れ目（、。改行・組になっていない開きかっこ）までさかのぼって取る。
 * 途中のかっこ書きは、式（×÷＋−を含む）ならそのまま残し、文なら「（…）」にちぢめる。
 * stop は、止まった切れ目の位置（文の頭まで行ったら -1）
 */
function leftOf(text: string, start: number, limit: number): { text: string; stop: number } {
  let out = ''
  let i = start - 1
  while (i >= 0) {
    const ch = text.charAt(i)
    if (ch === '\n' && isSoftWrap(text, i)) {
      out = out.replace(INDENT, '')
      i--
      continue
    }
    if (BREAKS.includes(ch) || OPENERS.includes(ch)) break
    if (CLOSERS.includes(ch)) {
      const open = openerOf(text, i)
      if (open < 0) break
      const group = joinWraps(text.slice(open, i + 1))
      out = (OPERATOR.test(group) ? group : `${group.charAt(0)}…${group.charAt(group.length - 1)}`) + out
      i = open - 1
      continue
    }
    out = ch + out
    i--
  }
  out = out.replace(/^[\s　]+/, '')
  return { text: out.length > limit ? `…${out.slice(out.length - limit)}` : out, stop: i }
}

/** 数字の右側を、句の切れ目（、。改行・かっこ）まで取る */
function rightOf(text: string, end: number, limit: number): string {
  let out = ''
  let i = end
  while (i < text.length) {
    const ch = text.charAt(i)
    if (ch === '\n' && isSoftWrap(text, i)) {
      i++
      while (text.charAt(i) === '　' || text.charAt(i) === ' ') i++
      continue
    }
    if (BREAKS.includes(ch) || OPENERS.includes(ch) || CLOSERS.includes(ch)) break
    out += ch
    i++
  }
  out = out.replace(/[\s　]+$/, '')
  return out.length > limit ? `${out.slice(0, limit)}…` : out
}

/**
 * 表の形の資料（「材料：期首400、仕入3,000、期末600」）で、「、」「。」で切った句の前にある行の見出し（「材料：」）。
 * 見出しと句のあいだが短ければそのまま、長ければ「…」でつなぐ。見出しがなければ空
 */
function rowHead(text: string, stop: number): string {
  if (stop < 0 || !'、。'.includes(text.charAt(stop))) return ''
  let from = stop
  while (from > 0 && !(text.charAt(from - 1) === '\n' && !isSoftWrap(text, from - 1))) from--
  const row = joinWraps(text.slice(from, stop + 1)).replace(/^[ 　]*(?:［[^］]*］)?/, '')
  const colon = row.indexOf('：')
  if (colon < 1 || colon > ROW_HEAD) return ''
  const gap = row.slice(colon + 1)
  return row.slice(0, colon + 1) + (gap.length <= ROW_GAP ? gap : '…')
}

/** 問題文・資料の中の数字を、まわりの句ごと引く */
function quote(text: string, token: Token): string {
  const left = leftOf(text, token.start, QUOTE_LEFT)
  const right = rightOf(text, token.end, QUOTE_RIGHT)
  let head = rowHead(text, left.stop)
  // 「直接労務費300円、10時間」の「10時間」のように句が数字だけのときは、1つ前の句も付ける
  if (head === '' && left.text === '' && right === '' && text.charAt(left.stop) === '、') head = `${leftOf(text, left.stop, QUOTE_LEFT).text}、`
  return head + left.text + text.slice(token.start, token.end) + right
}

/** 数字の直前が「＝」なら、その「＝」の位置。そうでなければ -1 */
function equalsBefore(text: string, start: number): number {
  let i = start - 1
  while (i >= 0 && (text.charAt(i) === ' ' || text.charAt(i) === '　')) i--
  return i >= 0 && (text.charAt(i) === '＝' || text.charAt(i) === '=') ? i : -1
}

interface Answer {
  value: number
  unit: string
  text: string
}

function answers(q: ExplainedQuestion): Answer[] {
  if (q.type === 'journal') {
    return [
      ...q.answer.debit.map((l) => ({ value: l.amount, unit: '円', text: `借方 ${l.account}` })),
      ...q.answer.credit.map((l) => ({ value: l.amount, unit: '円', text: `貸方 ${l.account}` })),
    ]
  }
  if (q.type === 'numeric') return q.answer.values.map((v) => ({ value: v.value, unit: normalizeUnit(v.unit ?? ''), text: v.label }))
  return []
}

/** 文の中の、となり合う2字の組（数字・記号・空白を含むものは除く） */
function pairs(text: string): Set<string> {
  const out = new Set<string>()
  for (let i = 0; i + 1 < text.length; i++) {
    const pair = text.slice(i, i + 2)
    if (!/[0-9,.\s　…：、。（）()「」＝=×÷＋−]/.test(pair)) out.add(pair)
  }
  return out
}

/**
 * 重なりを除き、解説のその数字のまわりの言葉と近いものを先にして、上限までにしぼる。
 * 「売掛金を貸方に1,200円」なら、「買掛金1,200円」より「売掛金1,200円」を先に出す（並べかえるだけで、消しはしない）
 */
function pick(sources: NumberSource[], around: Set<string>): NumberSource[] {
  const seen = new Set<string>()
  const distinct = sources.filter((s) => (seen.has(s.text) ? false : (seen.add(s.text), true)))
  const score = (s: NumberSource) => [...pairs(s.text)].filter((p) => around.has(p)).length
  return distinct
    .map((s, i) => ({ s, i, score: score(s) }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, MAX_PER_KIND)
    .map((x) => x.s)
}

/** 解説を1文ずつに分ける。閉じかっこの前の「。」では切らない */
function sentenceRanges(text: string): [number, number][] {
  const out: [number, number][] = []
  let from = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '。' || '」』）)'.includes(text[i + 1] ?? '')) continue
    out.push([from, i + 1])
    from = i + 1
  }
  out.push([from, text.length])
  return out
    .map(([s, e]): [number, number] => {
      while (s < e && /\s/.test(text.charAt(s))) s++
      while (e > s && /\s/.test(text.charAt(e - 1))) e--
      return [s, e]
    })
    .filter(([s, e]) => e > s)
}

/**
 * 解説を1文ずつ、文字と「同じ数字のある所が分かった数字」に分ける。
 * 文をつなげると、もとの解説（文のあいだの空白を除く）に戻る。
 */
export function annotateExplanation(q: ExplainedQuestion): ExplainPart[][] {
  const text = q.explanation
  const source = (q.context ? `${q.context}\n` : '') + q.question
  const sourceTokens = tokens(source)
  const answerList = answers(q)
  const explainTokens = tokens(text)

  // 解説の中の式：「…＝」の答えになっている数字
  const formulas = explainTokens.flatMap((t) => {
    const eq = equalsBefore(text, t.start)
    if (eq < 0) return []
    return [{ token: t, text: leftOf(text, eq, FORMULA_LEFT).text + text.slice(eq, t.end) }]
  })

  const sourcesOf = (t: Token): NumberSource[] => {
    // 式の答えそのものは、ここで計算して出した数なので、問題文にたまたま同じ数字があっても出さない
    const computedHere = equalsBefore(text, t.start) >= 0
    const fromQuestion = computedHere
      ? []
      : sourceTokens.filter((s) => s.value === t.value && sameUnit(t, s)).map((s): NumberSource => ({ kind: 'question', text: quote(source, s) }))
    // その数字が式の答えそのもののときは、式は目の前にあるので出さない
    const fromFormula = formulas
      .filter((f) => f.token !== t && f.token.value === t.value && sameUnit(t, f.token))
      .map((f): NumberSource => ({ kind: 'formula', text: f.text }))
    const fromAnswer = answerList.filter((a) => a.value === t.value && sameUnit(t, a)).map((a): NumberSource => ({ kind: 'answer', text: a.text }))
    const around = pairs(leftOf(text, t.start, QUOTE_LEFT).text + rightOf(text, t.end, QUOTE_RIGHT))
    return [...pick(fromFormula, around), ...pick(fromQuestion, around), ...pick(fromAnswer, around)]
  }

  return sentenceRanges(text).map(([from, to]) => {
    const parts: ExplainPart[] = []
    let at = from
    for (const t of explainTokens) {
      if (t.start < from || t.end > to) continue
      const sources = sourcesOf(t)
      if (sources.length === 0) continue
      if (t.start > at) parts.push({ text: text.slice(at, t.start), sources: [] })
      parts.push({ text: text.slice(t.start, t.end), sources })
      at = t.end
    }
    if (at < to) parts.push({ text: text.slice(at, to), sources: [] })
    return parts
  })
}
