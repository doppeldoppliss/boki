// 問題ファイルを決まった書式のJSON文字列にする。
// スクリプトが問題ファイルを書き換えるとき（verified への更新など）に、手で書いた書式を崩さないため。

const QUESTION_ORDER = [
  'id',
  'type',
  'field',
  'topic',
  'examSection',
  'revision2027',
  'status',
  'difficulty',
  'groupId',
  'context',
  'question',
  'choices',
  'answer',
  'explanation',
  'note',
  'meta',
]
const META_ORDER = ['createdAt', 'updatedAt', 'rev', 'author', 'verifiedBy', 'verifiedAt']
const LINE_ORDER = ['account', 'amount']
const VALUE_ORDER = ['label', 'value', 'unit', 'formula', 'direction']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 決めた順にキーを並べる。順番表にないキーは後ろに付ける（データを落とさない） */
function entries(obj: Record<string, unknown>, order: string[]): [string, unknown][] {
  const known = order.filter((k) => k in obj && obj[k] !== undefined)
  const rest = Object.keys(obj).filter((k) => !order.includes(k) && obj[k] !== undefined)
  return [...known, ...rest].map((k) => [k, obj[k]])
}

/** 1行に収める書き方：{ "a": 1, "b": 2 } / ["x", "y"] */
function inline(value: unknown, order: string[] = []): string {
  if (Array.isArray(value)) return `[${value.map((v) => inline(v)).join(', ')}]`
  if (isRecord(value)) {
    const parts = entries(value, order).map(([k, v]) => `${JSON.stringify(k)}: ${inline(v)}`)
    return parts.length === 0 ? '{}' : `{ ${parts.join(', ')} }`
  }
  return JSON.stringify(value) ?? 'null'
}

/** 要素を1行ずつ書く配列 */
function block(items: string[], indent: string): string {
  if (items.length === 0) return '[]'
  return `[\n${items.map((item) => `${indent}  ${item}`).join(',\n')}\n${indent}]`
}

function formatAnswer(type: unknown, answer: unknown, indent: string): string {
  if (!isRecord(answer)) return inline(answer)
  const inner = `${indent}  `
  if (type === 'journal') {
    const sides = entries(answer, ['debit', 'credit']).map(([k, v]) => {
      const body = Array.isArray(v) ? block(v.map((line) => inline(line, LINE_ORDER)), inner) : inline(v)
      return `${inner}${JSON.stringify(k)}: ${body}`
    })
    return `{\n${sides.join(',\n')}\n${indent}}`
  }
  if (type === 'numeric') {
    const parts = entries(answer, ['values']).map(([k, v]) => {
      const body = Array.isArray(v) ? block(v.map((item) => inline(item, VALUE_ORDER)), inner) : inline(v)
      return `${inner}${JSON.stringify(k)}: ${body}`
    })
    return `{\n${parts.join(',\n')}\n${indent}}`
  }
  return inline(answer)
}

function formatQuestion(question: unknown): string {
  const indent = '    '
  if (!isRecord(question)) return `  ${inline(question)}`
  const lines = entries(question, QUESTION_ORDER).map(([k, v]) => {
    let body: string
    if (k === 'answer') {
      body = formatAnswer(question.type, v, indent)
    } else if (k === 'choices' && question.type === 'choice' && Array.isArray(v)) {
      body = block(v.map((c) => inline(c)), indent)
    } else if (k === 'meta') {
      body = inline(v, META_ORDER)
    } else {
      body = inline(v)
    }
    return `${indent}${JSON.stringify(k)}: ${body}`
  })
  return `  {\n${lines.join(',\n')}\n  }`
}

/** 問題の配列を、問題ファイルの書式の文字列にする（改行はLF、末尾に改行1つ） */
export function formatQuestionsFile(questions: unknown[]): string {
  if (questions.length === 0) return '[]\n'
  return `[\n${questions.map(formatQuestion).join(',\n')}\n]\n`
}

/** 大問セット・模試のファイル（1ファイル＝1つ）の書式。JSON をそのまま2字下げで書く（改行はLF、末尾に改行1つ） */
export function formatSetFile(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}
