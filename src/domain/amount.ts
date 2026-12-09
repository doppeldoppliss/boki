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
 * incomplete：打ちかけの式（最後が演算子・小数点・開きかっこ、かっこが閉じていない）。打っている途中は知らせない
 */
export type FormulaResult = { value: number; negative?: true } | { error: string; incomplete?: true }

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
 * 「600*」「(100+」のような打ちかけの式は、error に incomplete を付ける（演算子を1つ打っただけで知らせを出さないため。2026-12-09 本人の希望）
 */
export function evaluateFormula(text: string): FormulaResult {
  const src = normalizeFormula(text)
  if (src === '' || !/^[0-9.+\-*/()]+$/.test(src)) return { error: '式が読めません' }
  const open = (src.match(/\(/g) ?? []).length - (src.match(/\)/g) ?? []).length
  if (/[+\-*/(.]$/.test(src) || open > 0) return { error: '式が途中です', incomplete: true }
  let pos = 0
  const peek = () => src[pos]
  const fail = (): never => {
    throw new Error('式が読めません')
  }
  const number = (): number => {
    const m = /^\d+(\.\d+)?|^\.\d+/.exec(src.slice(pos))
    if (!m) return fail()
    pos += m[0].length
    return Number(m[0])
  }
  const factor = (): number => {
    if (peek() === '-') {
      pos++
      return -factor()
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
  const term = (): number => {
    let v = factor()
    while (peek() === '*' || peek() === '/') {
      const op = src[pos++]
      const r = factor()
      if (op === '/' && r === 0) throw new Error('0では割れません')
      v = op === '*' ? v * r : v / r
    }
    return v
  }
  const expr = (): number => {
    let v = term()
    while (peek() === '+' || peek() === '-') {
      const op = src[pos++]
      const r = term()
      v = op === '+' ? v + r : v - r
    }
    return v
  }
  let value: number
  try {
    value = expr()
    if (pos !== src.length) fail()
  } catch (e) {
    return { error: e instanceof Error ? e.message : '式が読めません' }
  }
  const rounded = Math.round(value)
  if (Math.abs(value - rounded) > 1e-9) return { error: '整数になりません' }
  if (Math.abs(rounded) > 999_999_999_999) return { error: '大きすぎます' }
  // + 0 は「-0」を 0 にそろえるため
  return rounded < 0 ? { value: -rounded, negative: true } : { value: rounded + 0 }
}
