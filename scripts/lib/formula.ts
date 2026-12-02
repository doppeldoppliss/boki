// 数値問題の formula（数字と + - * / ( ) だけの式）を評価する。
// 小数の誤差で「一致しない」と誤判定しないよう、分数（bigint）で正確に計算する。eval は使わない。

/** 既約分数。d は必ず正 */
export interface Fraction {
  n: bigint
  d: bigint
}

export type FormulaResult =
  | { ok: true; value: Fraction; /** 式に出てくる数字（書かれたままの文字列） */ literals: string[] }
  | { ok: false; error: string }

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a
  let y = b < 0n ? -b : b
  while (y !== 0n) {
    ;[x, y] = [y, x % y]
  }
  return x
}

export function makeFraction(n: bigint, d: bigint): Fraction {
  if (d < 0n) {
    n = -n
    d = -d
  }
  const g = gcd(n, d) || 1n
  return { n: n / g, d: d / g }
}

/** "1450" や "0.05" を分数にする。数字として読めなければ null */
export function parseDecimal(text: string): Fraction | null {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(text)
  if (!m) return null
  const intPart = m[1] ?? '0'
  const fracPart = m[2] ?? ''
  return makeFraction(BigInt(intPart + fracPart), 10n ** BigInt(fracPart.length))
}

export function fractionEquals(a: Fraction, b: Fraction): boolean {
  return a.n === b.n && a.d === b.d
}

export function fractionFromInteger(value: number): Fraction {
  return { n: BigInt(value), d: 1n }
}

/** 分数を表示用の文字列にする（整数ならそのまま、割り切れなければ小数の近似） */
export function fractionToString(f: Fraction): string {
  if (f.d === 1n) return f.n.toString()
  return `${Number(f.n) / Number(f.d)}（割り切れない）`
}

type Token = { kind: 'num'; text: string } | { kind: 'op'; text: '+' | '-' | '*' | '/' | '(' | ')' }

function tokenize(source: string): Token[] | string {
  const tokens: Token[] = []
  let i = 0
  while (i < source.length) {
    const ch = source[i] as string
    if (ch === ' ') {
      i++
      continue
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '(' || ch === ')') {
      tokens.push({ kind: 'op', text: ch })
      i++
      continue
    }
    const m = /^\d+(?:\.\d+)?/.exec(source.slice(i))
    if (m) {
      tokens.push({ kind: 'num', text: m[0] })
      i += m[0].length
      continue
    }
    return `式に使えない文字「${ch}」がある（使えるのは半角の数字と + - * / ( ) だけ）`
  }
  return tokens
}

class FormulaError extends Error {}

export function evaluateFormula(source: string): FormulaResult {
  const tokens = tokenize(source)
  if (typeof tokens === 'string') return { ok: false, error: tokens }
  if (tokens.length === 0) return { ok: false, error: '式が空' }

  let pos = 0
  const peek = (): Token | undefined => tokens[pos]
  const isOp = (text: string): boolean => {
    const t = peek()
    return t !== undefined && t.kind === 'op' && t.text === text
  }

  // expr = term (('+' | '-') term)*
  const expr = (): Fraction => {
    let left = term()
    while (isOp('+') || isOp('-')) {
      const minus = isOp('-')
      pos++
      const right = term()
      left = makeFraction(left.n * right.d + (minus ? -1n : 1n) * right.n * left.d, left.d * right.d)
    }
    return left
  }

  // term = unary (('*' | '/') unary)*
  const term = (): Fraction => {
    let left = unary()
    while (isOp('*') || isOp('/')) {
      const divide = isOp('/')
      pos++
      const right = unary()
      if (divide) {
        if (right.n === 0n) throw new FormulaError('0で割っている')
        left = makeFraction(left.n * right.d, left.d * right.n)
      } else {
        left = makeFraction(left.n * right.n, left.d * right.d)
      }
    }
    return left
  }

  // unary = '-' unary | primary
  const unary = (): Fraction => {
    if (isOp('-')) {
      pos++
      const inner = unary()
      return { n: -inner.n, d: inner.d }
    }
    return primary()
  }

  // primary = 数字 | '(' expr ')'
  const primary = (): Fraction => {
    const t = peek()
    if (t === undefined) throw new FormulaError('式が途中で終わっている')
    if (t.kind === 'num') {
      pos++
      const value = parseDecimal(t.text)
      if (!value) throw new FormulaError(`数字として読めない「${t.text}」`)
      return value
    }
    if (t.text === '(') {
      pos++
      const inner = expr()
      if (!isOp(')')) throw new FormulaError('かっこが閉じていない')
      pos++
      return inner
    }
    throw new FormulaError(`「${t.text}」の位置がおかしい`)
  }

  try {
    const value = expr()
    const rest = peek()
    if (rest !== undefined) throw new FormulaError(`「${rest.text}」の位置がおかしい`)
    return {
      ok: true,
      value,
      literals: tokens.filter((t) => t.kind === 'num').map((t) => t.text),
    }
  } catch (e) {
    if (e instanceof FormulaError) return { ok: false, error: e.message }
    throw e
  }
}
