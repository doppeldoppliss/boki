// 金額の表示と入力の変換

/** 3桁区切りで表示する（1050000 → "1,050,000"） */
export function formatAmount(amount: number): string {
  return amount.toLocaleString('ja-JP')
}

/**
 * 小数点やマイナスの記号（. ． - − － △ ▲）が入っているか。
 * このアプリの答えはすべて0以上の整数なので、入ったら数字として読まずに知らせる（「2.5」を 25 と読まないため）
 */
export function hasNonIntegerMark(text: string): boolean {
  return /[.．−－△▲-]/.test(text)
}

/**
 * 入力された文字列から金額を読む。全角数字・カンマ・空白・「円」などは無視する。
 * 数字が1つもなければ null（未入力）。
 */
export function parseAmount(text: string): number | null {
  const digits = text
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\D/g, '')
    .slice(0, 12)
  return digits === '' ? null : Number(digits)
}

/**
 * 答えの欄に打った式か（数字のほかに ＋ − × ÷ ・かっこ・小数点が入っている）。
 * 式なら、欄の中で計算してから入れる（PCで電卓の窓と欄を行き来しなくてよいように。2026-12-08 本人の希望。docs/plan.md 6章44）
 */
export function isFormula(text: string): boolean {
  return /[+＋*＊×xX/／÷()（）.．\-−－]/.test(text)
}

/**
 * negative：答えがマイナスだった（value は符号を外した数）。差異や損益の向きを決める手がかりに、マイナスだったことを見せて、欄には符号を外して入れる。
 * partial：打ちかけの式（最後が演算子・小数点・開きかっこ、かっこが閉じていない）を、そこまでで計算した暫定の値（「4000+」→ 4000）。
 * incomplete：打ちかけで、暫定の値も出せない式（「(」「-」だけなど）。打っている途中は知らせない
 */
export type FormulaResult = { value: number; negative?: true; partial?: true } | { error: string; incomplete?: true }

/** 打ちかけの式から、最後の演算子・小数点・開きかっこを取り、閉じていないかっこを閉じる（「(100+200)*(」→「(100+200)」） */
function settleFormula(src: string): string {
  let s = src
  while (/[+\-*/(.]$/.test(s)) s = s.slice(0, -1)
  const open = (s.match(/\(/g) ?? []).length - (s.match(/\)/g) ?? []).length
  return s + ')'.repeat(Math.max(open, 0))
}

function isUnsettled(src: string): boolean {
  const open = (src.match(/\(/g) ?? []).length - (src.match(/\)/g) ?? []).length
  return /[+\-*/(.]$/.test(src) || open > 0
}

/** 式の記号を半角にそろえ、カンマ・空白・「円」を除く */
function normalizeFormula(text: string): string {
  return text
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[，,\s円]/g, '')
    .replace(/[＋]/g, '+')
    .replace(/[−－]/g, '-')
    .replace(/[＊×xX]/g, '*')
    .replace(/[／÷]/g, '/')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/．/g, '.')
}

/**
 * 式を計算する（四則とかっこ。掛け算・割り算が先）。答えの欄に入れられるのは0以上の整数だけなので、
 * 割り切れないときは error を返す。式として読めないときも error。
 * マイナスになるときは、符号を外した数に negative を付ける（答えはすべて0以上で、損失・不利差異は向きや△で表すため。2026-12-09 本人の希望）。
 * 「4000+」「(100+200」のような打ちかけの式は、そこまでで計算した暫定の値に partial を付ける（演算子を打っただけで知らせを出さず、
 * 値を見ながら打てるように。2026-12-09 本人の希望）。暫定の値も出せないときは error に incomplete を付ける
 */
export function evaluateFormula(text: string): FormulaResult {
  const src = normalizeFormula(text)
  if (src === '' || !/^[0-9.+\-*/()]+$/.test(src)) return { error: '式が読めません' }
  if (isUnsettled(src)) {
    const settled = settleFormula(src)
    const provisional = settled === '' ? null : evaluateFormula(settled)
    return provisional !== null && 'value' in provisional ? { ...provisional, partial: true } : { error: '式が途中です', incomplete: true }
  }
  // 分数（分子／分母の整数）で正確に計算する。小数で計算すると、7〜8けたの数を 0.7 などで割ったときに
  // 誤差が出て、正しい式を「整数になりません」と断ってしまうため（2026-12-11）
  let pos = 0
  const peek = () => src[pos]
  const fail = (): never => {
    throw new Error('式が読めません')
  }
  const number = (): Ratio => {
    const m = /^\d+(\.\d+)?|^\.\d+/.exec(src.slice(pos))
    if (!m) return fail()
    pos += m[0].length
    const [whole = '', decimals = ''] = m[0].split('.')
    return ratio(BigInt((whole || '0') + decimals), 10n ** BigInt(decimals.length))
  }
  const factor = (): Ratio => {
    if (peek() === '-') {
      pos++
      const v = factor()
      return { n: -v.n, d: v.d }
    }
    if (peek() === '(') {
      pos++
      const v = expr()
      if (peek() !== ')') fail()
      pos++
      return v
    }
    return number()
  }
  const term = (): Ratio => {
    let v = factor()
    while (peek() === '*' || peek() === '/') {
      const op = src[pos++]
      const r = factor()
      if (op === '/' && r.n === 0n) throw new Error('0では割れません')
      v = op === '*' ? ratio(v.n * r.n, v.d * r.d) : ratio(v.n * r.d, v.d * r.n)
    }
    return v
  }
  const expr = (): Ratio => {
    let v = term()
    while (peek() === '+' || peek() === '-') {
      const op = src[pos++]
      const r = term()
      v = ratio(op === '+' ? v.n * r.d + r.n * v.d : v.n * r.d - r.n * v.d, v.d * r.d)
    }
    return v
  }
  let value: Ratio
  try {
    value = expr()
    if (pos !== src.length) fail()
  } catch (e) {
    return { error: e instanceof Error ? e.message : '式が読めません' }
  }
  if (value.d !== 1n) return { error: '整数になりません' }
  const abs = value.n < 0n ? -value.n : value.n
  if (abs > 999_999_999_999n) return { error: '大きすぎます' }
  return value.n < 0n ? { value: Number(abs), negative: true } : { value: Number(abs) }
}

/** 式の計算に使う分数（d はいつも正、約分ずみ） */
interface Ratio {
  n: bigint
  d: bigint
}

function ratio(n: bigint, d: bigint): Ratio {
  if (d < 0n) {
    n = -n
    d = -d
  }
  let a = n < 0n ? -n : n
  let b = d
  while (b !== 0n) [a, b] = [b, a % b]
  return a === 0n ? { n: 0n, d: 1n } : { n: n / a, d: d / a }
}

/** スマホの金額の欄で、端末のキーボードのかわりに出すキー（docs/plan.md 6章59） */
export type KeypadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '00' | '.' | '＋' | '−' | '×' | '÷' | '(' | ')' | 'BS'

const KEYPAD_OPS = ['＋', '−', '×', '÷'] as const

const isComma = (c: string | undefined): boolean => c === ',' || c === '，'

/** カンマ以外の文字の数（カーソルの位置は、3桁区切りのカンマを数えずに決める） */
function significantCount(text: string): number {
  let n = 0
  for (const c of text) if (!isComma(c)) n++
  return n
}

/**
 * スマホのキーのカーソルの位置（docs/plan.md 6章62）。「カーソルより右にある文字の数（カンマは数えない）」で持つ。0 がいちばん右。
 * 右から数えるのは、カーソルの左で打っても消しても、数字に読み直して3桁区切りのカンマが付けかわっても、
 * カーソルの右にある文字は変わらないから（左から数えると、カンマが増えるたびにずれる）。
 * delta だけ動かした位置を返す（＋1＝1文字左へ、−1＝1文字右へ。端で止まる）
 */
export function moveCaret(text: string, tail: number, delta: number): number {
  return Math.min(Math.max(tail + delta, 0), significantCount(text))
}

/** カーソルが、文字列の何文字目の前にあるか（カンマのすぐ左には置かず、カンマの右に置く：「3,|600」） */
export function caretIndex(text: string, tail: number): number {
  let left = moveCaret(text, tail, 0)
  let i = text.length
  while (left > 0 && i > 0) {
    i--
    if (!isComma(text[i])) left--
  }
  return i
}

/**
 * 欄の文字の、カーソルの位置で、押したキーを打った文字を返す（欄に打ったのと同じように読ませる。式なら式として計算する）。
 * カーソルの位置（右から数えた数）は、打っても消しても変わらない。
 * - ⌫（BS）はカーソルの左の1文字を消す（3桁区切りのカンマは飛ばして、その左の数字を消す。カンマは数字に読むときに外れる）
 * - 演算（＋−×÷）を、演算のすぐ右で押したら、その演算と入れかえる（電卓と同じ）。左に何もない所では ＋×÷ は受けない
 */
export function typeKeypadKeyAt(text: string, tail: number, key: KeypadKey): string {
  const at = caretIndex(text, tail)
  const right = text.slice(at)
  const left = text.slice(0, at)
  /** カーソルの左（すぐ左のカンマは外す） */
  const body = left.replace(/[,，]+$/, '')
  if (key === 'BS') return body.slice(0, -1) + right
  if ((KEYPAD_OPS as readonly string[]).includes(key)) {
    if (body === '' && key !== '−') return text
    if ((KEYPAD_OPS as readonly string[]).includes(body.slice(-1))) return body.slice(0, -1) + key + right
  }
  return left + key + right
}

/** 欄の文字のいちばん右で、押したキーを打った文字を返す（カーソルを動かしていないとき） */
export function typeKeypadKey(text: string, key: KeypadKey): string {
  return typeKeypadKeyAt(text, 0, key)
}
