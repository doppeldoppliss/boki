// 簡単な電卓。実物の電卓と同じく、押した順に計算する（2＋3×4＝20）。
// 小数の誤差（0.1＋0.2＝0.30000000000000004）が出ないよう、分数（BigInt）で計算する。

export type CalcOp = '+' | '-' | '*' | '/'
export type CalcKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '00' | '.' | CalcOp | '=' | 'C' | 'BS'

interface Frac {
  n: bigint
  d: bigint
}

export interface CalcState {
  /** いま入力中の数字（"1200"、"0.5" など）。null なら入力していない（直前の結果を表示） */
  entry: string | null
  /** 直前までの計算結果 */
  acc: Frac | null
  /** 次に使う演算 */
  op: CalcOp | null
  /** 0で割った、けたがあふれた */
  error: boolean
}

/** 表示できる数字のけた数（実物の電卓と同じ12けた） */
export const MAX_DIGITS = 12

export const initialCalc: CalcState = { entry: null, acc: null, op: null, error: false }

const ZERO: Frac = { n: 0n, d: 1n }

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a
  let y = b < 0n ? -b : b
  while (y !== 0n) [x, y] = [y, x % y]
  return x
}

function frac(n: bigint, d: bigint): Frac {
  if (d < 0n) {
    n = -n
    d = -d
  }
  const g = gcd(n, d) || 1n
  return { n: n / g, d: d / g }
}

function parseEntry(entry: string): Frac {
  const [intPart = '0', decPart = ''] = entry.split('.')
  return frac(BigInt((intPart || '0') + decPart), 10n ** BigInt(decPart.length))
}

function apply(a: Frac, op: CalcOp, b: Frac): Frac | null {
  switch (op) {
    case '+':
      return frac(a.n * b.d + b.n * a.d, a.d * b.d)
    case '-':
      return frac(a.n * b.d - b.n * a.d, a.d * b.d)
    case '*':
      return frac(a.n * b.n, a.d * b.d)
    case '/':
      return b.n === 0n ? null : frac(a.n * b.d, a.d * b.n)
  }
}

function digitsOf(entry: string): number {
  return entry.replace('.', '').replace(/^0+(?=\d)/, '').length
}

/** 整数部が12けたを超えたら表示できない */
function overflows(x: Frac): boolean {
  const abs = x.n < 0n ? -x.n : x.n
  return (abs / x.d).toString().length > MAX_DIGITS
}

/** いまの演算を計算して acc に入れる。entry がなければ何もしない */
function settle(s: CalcState): CalcState {
  if (s.entry === null) return s
  const b = parseEntry(s.entry)
  const result = s.acc && s.op ? apply(s.acc, s.op, b) : b
  if (result === null || overflows(result)) return { ...initialCalc, error: true }
  return { entry: null, acc: result, op: null, error: false }
}

function isOp(key: CalcKey): key is CalcOp {
  return key === '+' || key === '-' || key === '*' || key === '/'
}

export function pressKey(s: CalcState, key: CalcKey): CalcState {
  if (key === 'C') return initialCalc
  if (s.error) return s // エラーのあとは C しか受けつけない

  if (key === 'BS') {
    if (s.entry === null) return s
    const entry = s.entry.slice(0, -1)
    return { ...s, entry: entry === '' ? null : entry }
  }

  if (/^\d+$/.test(key) || key === '.') {
    // 「＝」のあとに数字を打ったら、新しい計算を始める
    const base = s.entry === null && s.op === null ? { ...s, acc: null } : s
    let entry = base.entry ?? ''
    if (key === '.') {
      if (entry.includes('.')) return s
      entry = entry === '' ? '0.' : `${entry}.`
    } else {
      entry = entry === '' || entry === '0' ? key.replace(/^0+/, '') || '0' : entry + key
    }
    if (digitsOf(entry) > MAX_DIGITS) return s
    return { ...base, entry }
  }

  if (key === '=') {
    if (s.entry === null) return { ...s, op: null }
    return settle(s)
  }

  if (!isOp(key)) return s

  // 演算キー：入力中の数字があれば、それまでの計算をしてから次の演算を待つ
  if (s.entry === null) {
    return { ...s, acc: s.acc ?? ZERO, op: key }
  }
  const settled = settle(s)
  return settled.error ? settled : { ...settled, op: key }
}

/** 3けたごとにカンマを入れる */
function withCommas(intDigits: string): string {
  return intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** 分数を、12けたに収まる小数の文字列にする（端数は四捨五入） */
export function formatFrac(x: Frac): string {
  const negative = x.n < 0n
  const abs = negative ? -x.n : x.n
  const intLen = (abs / x.d).toString().length
  const decimals = Math.max(0, MAX_DIGITS - intLen)
  const scale = 10n ** BigInt(decimals)
  const rounded = (abs * scale * 2n + x.d) / (x.d * 2n)
  const text = rounded.toString().padStart(decimals + 1, '0')
  const intPart = text.slice(0, text.length - decimals)
  const decPart = decimals > 0 ? text.slice(text.length - decimals).replace(/0+$/, '') : ''
  const body = withCommas(intPart) + (decPart ? `.${decPart}` : '')
  return negative && body !== '0' ? `−${body}` : body
}

/** 画面に出す数字 */
export function displayOf(s: CalcState): string {
  if (s.error) return 'E'
  if (s.entry !== null) {
    const [intPart = '0', decPart] = s.entry.split('.')
    return withCommas(intPart) + (decPart !== undefined ? `.${decPart}` : '')
  }
  return formatFrac(s.acc ?? ZERO)
}

/**
 * キーボードの Enter を電卓の「＝」として受けるか。演算（＋−×÷）を押して、まだ「＝」を押していないときだけ受ける。
 * それ以外（計算し終えた・数字だけ）の Enter は、画面の操作（解答する・次の問題へ など）にゆずる。
 */
export function takesEnter(state: CalcState): boolean {
  return state.op !== null && !state.error
}
