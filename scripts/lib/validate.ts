// 問題データの機械チェック（docs/plan.md 3章の2）。ファイルの読み書きはせず、渡されたデータだけを調べる純粋関数。
// error は直すまでビルドを止める。warning は目で確認する（止めない）。
import {
  evaluateFormula,
  fractionEquals,
  fractionFromInteger,
  fractionToString,
  makeFraction,
  parseDecimal,
} from './formula'
import type { Fraction } from './formula'

export type IssueLevel = 'error' | 'warning'

export interface Issue {
  level: IssueLevel
  /** data/ からの相対パスなど、どのファイルの話か */
  file: string
  /** 問題ID（分かるとき） */
  id?: string
  message: string
}

export interface QuestionFile {
  /** リポジトリ直下からのパス（/ 区切り）。例: data/questions/commercial/fixed-assets.json */
  path: string
  /** JSON を読んだままの中身 */
  data: unknown
}

export interface ValidateInput {
  accounts: unknown
  topics: unknown
  files: QuestionFile[]
}

type Label = 'removed2027' | 'changed2027'

const FIELDS = ['commercial', 'industrial']
const TYPES = ['journal', 'numeric', 'choice']
const STATUSES = ['draft', 'verified', 'retired']
const LABELS = ['removed2027', 'changed2027']
const DIRECTIONS = ['借方', '貸方', '益', '損']
const AUTHORS = ['claude', 'human']
const CATEGORIES = [
  'asset',
  'contra-asset',
  'liability',
  'equity',
  'revenue',
  'expense',
  'cost',
  'other',
]

const QUESTION_KEYS = [
  'id',
  'type',
  'field',
  'topic',
  'examSection',
  'revision2027',
  'status',
  'difficulty',
  'question',
  'choices',
  'answer',
  'explanation',
  'note',
  'meta',
  'groupId',
  'context',
]
const META_KEYS = ['createdAt', 'updatedAt', 'rev', 'author', 'verifiedBy', 'verifiedAt']
const VALUE_KEYS = ['label', 'value', 'unit', 'formula', 'direction']

/** 仕訳の勘定科目の選択肢の数（商業＝第1問に合わせて8、工業＝第4問(1)に合わせて6） */
export const JOURNAL_CHOICE_COUNT: Record<string, number> = { commercial: 8, industrial: 6 }

/** 本試験の解答欄は借方・貸方それぞれ4行 */
const MAX_LINES_PER_SIDE = 4

/** 問題文にこの言葉があるのにラベルがなければ警告する */
const LABEL_KEYWORDS: { pattern: RegExp; label: Label; commercialOnly?: boolean }[] = [
  { pattern: /手形/, label: 'removed2027' },
  { pattern: /小切手/, label: 'removed2027' },
  { pattern: /リース/, label: 'changed2027' },
  { pattern: /家賃|地代|賃借/, label: 'changed2027', commercialOnly: true },
]

const ID_PATTERN = /^([CI])-([A-Z][A-Z0-9]*)-(\d{3,4})$/
const FILE_PATTERN = /^data\/questions\/(commercial|industrial)\/([a-z0-9-]+)\.json$/

// ---- 小さな道具 ----

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function isDateString(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function labelRank(label: unknown): number {
  return label === 'removed2027' ? 2 : label === 'changed2027' ? 1 : 0
}

function yen(amount: number): string {
  return amount.toLocaleString('ja-JP')
}

function key(f: Fraction): string {
  return `${f.n}/${f.d}`
}

/**
 * 文章に出てくる数字を集める。全角数字と3桁区切りのカンマに対応。
 * 「5％」のように％が付く数字は、割合（0.05）としても数える。
 */
export function numbersInText(text: string): Set<string> {
  const normalized = text
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/，/g, ',')
    .replace(/．/g, '.')
    .replace(/％/g, '%')
    .replace(/(\d),(?=\d{3})/g, '$1')
  const found = new Set<string>()
  for (const m of normalized.matchAll(/\d+(?:\.\d+)?/g)) {
    const value = parseDecimal(m[0])
    if (!value) continue
    found.add(key(value))
    if (normalized[m.index + m[0].length] === '%') {
      found.add(key(makeFraction(value.n, value.d * 100n)))
    }
  }
  return found
}

// ---- マスタ ----

interface AccountInfo {
  label: Label | null
}

function validateAccounts(accounts: unknown, issues: Issue[]) {
  const file = 'data/accounts.json'
  const byName = new Map<string, AccountInfo>()
  /** 別名 → 正式な科目名 */
  const aliasOf = new Map<string, string>()
  const error = (message: string) => issues.push({ level: 'error', file, message })

  if (!Array.isArray(accounts)) {
    error('配列になっていない')
    return { byName, aliasOf }
  }
  accounts.forEach((account: unknown, i) => {
    if (!isRecord(account) || !isNonEmptyString(account.name)) {
      error(`${i + 1}番目：name がない`)
      return
    }
    const name = account.name
    if (!CATEGORIES.includes(account.category as string)) {
      error(`「${name}」：category が正しくない（${String(account.category)}）`)
    }
    if (account.revision2027 !== undefined && !LABELS.includes(account.revision2027 as string)) {
      error(`「${name}」：revision2027 が正しくない（${String(account.revision2027)}）`)
    }
    if (byName.has(name) || aliasOf.has(name)) error(`「${name}」が重複している`)
    byName.set(name, { label: (account.revision2027 as Label | undefined) ?? null })

    if (account.aliases !== undefined) {
      if (!Array.isArray(account.aliases) || !account.aliases.every(isNonEmptyString)) {
        error(`「${name}」：aliases は文字列の配列にする`)
        return
      }
      for (const alias of account.aliases as string[]) {
        if (byName.has(alias) || aliasOf.has(alias)) error(`別名「${alias}」が重複している`)
        aliasOf.set(alias, name)
      }
    }
  })
  // 後から出てきた科目名が、先に登録された別名と重なっていないか
  for (const [alias, name] of aliasOf) {
    if (byName.has(alias)) error(`「${name}」の別名「${alias}」が、別の科目名と重なっている`)
  }
  return { byName, aliasOf }
}

interface TopicInfo {
  field: string
}

function validateTopics(topics: unknown, issues: Issue[]): Map<string, TopicInfo> {
  const file = 'data/topics.json'
  const byId = new Map<string, TopicInfo>()
  const error = (message: string) => issues.push({ level: 'error', file, message })

  if (!Array.isArray(topics)) {
    error('配列になっていない')
    return byId
  }
  topics.forEach((topic: unknown, i) => {
    if (!isRecord(topic) || !isNonEmptyString(topic.id)) {
      error(`${i + 1}番目：id がない`)
      return
    }
    const id = topic.id
    if (byId.has(id)) error(`論点「${id}」が重複している`)
    if (!FIELDS.includes(topic.field as string)) error(`論点「${id}」：field が正しくない`)
    if (!isNonEmptyString(topic.name)) error(`論点「${id}」：name がない`)
    if (!isNonEmptyString(topic.group)) error(`論点「${id}」：group がない`)
    if (!isExamSections(topic.examSections)) {
      error(`論点「${id}」：examSections は 1〜5 の配列にする`)
    }
    byId.set(id, { field: String(topic.field) })
  })
  return byId
}

function isExamSections(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((s) => Number.isInteger(s) && s >= 1 && s <= 5) &&
    new Set(value).size === value.length
  )
}

// ---- 問題 ----

export function validateData(input: ValidateInput): Issue[] {
  const issues: Issue[] = []
  const { byName: accountByName, aliasOf } = validateAccounts(input.accounts, issues)
  const topicById = validateTopics(input.topics, issues)

  /** ID → 最初に出てきたファイル */
  const seenIds = new Map<string, string>()
  /** IDの略号（FIXED など）→ 使っている論点 */
  const topicsByAbbr = new Map<string, Set<string>>()
  /** 論点 → 使っている略号 */
  const abbrsByTopic = new Map<string, Set<string>>()
  /** groupId → そのグループで最初に出てきた問題の資料と論点、問題数 */
  const groups = new Map<string, { context: string; topic: string; file: string; count: number }>()

  for (const file of input.files) {
    const pathMatch = FILE_PATTERN.exec(file.path)
    if (!pathMatch) {
      issues.push({
        level: 'error',
        file: file.path,
        message: '置き場所は data/questions/<commercial|industrial>/<論点id>.json にする',
      })
    }
    if (!Array.isArray(file.data)) {
      issues.push({ level: 'error', file: file.path, message: '中身が問題の配列になっていない' })
      continue
    }
    file.data.forEach((raw: unknown, index) => {
      const id = isRecord(raw) && typeof raw.id === 'string' ? raw.id : undefined
      const report = (level: IssueLevel, message: string) => {
        issues.push({
          level,
          file: file.path,
          ...(id !== undefined ? { id } : {}),
          message: id !== undefined ? message : `${index + 1}問目：${message}`,
        })
      }
      const error = (message: string) => report('error', message)
      const warn = (message: string) => report('warning', message)

      if (!isRecord(raw)) {
        error('問題がオブジェクトになっていない')
        return
      }
      const q = raw

      for (const k of Object.keys(q)) {
        if (!QUESTION_KEYS.includes(k)) error(`知らない項目「${k}」がある（項目名の打ち間違い？）`)
      }

      // --- ID ---
      if (id === undefined) {
        error('id がない')
      } else {
        const m = ID_PATTERN.exec(id)
        if (!m) {
          error('id の形が正しくない（例：C-FIXED-001、I-MAT-001）')
        } else {
          const prefix = m[1] as string
          const abbr = `${prefix}-${m[2] as string}`
          if (q.field === 'commercial' && prefix !== 'C') error('商業簿記の id は C- で始める')
          if (q.field === 'industrial' && prefix !== 'I') error('工業簿記の id は I- で始める')
          if (typeof q.topic === 'string') {
            if (!topicsByAbbr.has(abbr)) topicsByAbbr.set(abbr, new Set())
            topicsByAbbr.get(abbr)?.add(q.topic)
            if (!abbrsByTopic.has(q.topic)) abbrsByTopic.set(q.topic, new Set())
            abbrsByTopic.get(q.topic)?.add(abbr)
          }
        }
        const firstFile = seenIds.get(id)
        if (firstFile !== undefined) {
          error(`id が重複している（${firstFile} にもある）`)
        } else {
          seenIds.set(id, file.path)
        }
      }

      // --- 共通項目 ---
      if (!TYPES.includes(q.type as string)) error(`type が正しくない（${String(q.type)}）`)
      if (!FIELDS.includes(q.field as string)) error(`field が正しくない（${String(q.field)}）`)
      if (!STATUSES.includes(q.status as string)) error(`status が正しくない（${String(q.status)}）`)
      if (q.difficulty !== 1 && q.difficulty !== 2 && q.difficulty !== 3) {
        error('difficulty は 1〜3 にする')
      }
      if (!isExamSections(q.examSection)) error('examSection は 1〜5 の重複のない配列にする')
      if (!('revision2027' in q)) {
        error('revision2027 がない（影響がなければ null と書く）')
      } else if (q.revision2027 !== null && !LABELS.includes(q.revision2027 as string)) {
        error(`revision2027 が正しくない（${String(q.revision2027)}）`)
      }
      if (!isNonEmptyString(q.question)) error('question（問題文）がない')
      if (!isNonEmptyString(q.explanation)) error('explanation（解説）がない')
      if (typeof q.note !== 'string') error('note がない')
      else if (q.note.trim() === '') warn('note（関連論点のメモ）が空')
      if (q.groupId !== undefined && !isNonEmptyString(q.groupId)) error('groupId が空')
      if (q.context !== undefined && !isNonEmptyString(q.context)) error('context が空')
      // --- 共通の資料を使うグループ：どの順で出題されても解けるよう、資料は全問で同じにする ---
      if (isNonEmptyString(q.groupId)) {
        if (!isNonEmptyString(q.context)) {
          error('groupId があるのに context（共通の資料）がない')
        } else {
          const group = groups.get(q.groupId)
          if (!group) {
            groups.set(q.groupId, { context: q.context, topic: String(q.topic), file: file.path, count: 1 })
          } else {
            group.count += 1
            if (group.context !== q.context) {
              error(`グループ ${q.groupId} の中で context（共通の資料）がそろっていない`)
            }
            if (group.topic !== String(q.topic)) {
              error(`グループ ${q.groupId} が複数の論点にまたがっている`)
            }
          }
        }
      }
      if (!Array.isArray(q.choices) || !q.choices.every(isNonEmptyString)) {
        error('choices は文字列の配列にする')
      }

      // --- 論点と置き場所 ---
      if (!isNonEmptyString(q.topic)) {
        error('topic がない')
      } else {
        const topic = topicById.get(q.topic)
        if (!topic) error(`topic「${q.topic}」が data/topics.json にない`)
        else if (topic.field !== q.field) error(`topic「${q.topic}」は ${topic.field} の論点`)
        if (pathMatch) {
          if (pathMatch[1] !== q.field) error(`field が置き場所（${pathMatch[1]}/）と合っていない`)
          if (pathMatch[2] !== q.topic) {
            error(`topic が置き場所（${pathMatch[2]}.json）と合っていない`)
          }
        }
      }

      validateMeta(q, error)

      const question = typeof q.question === 'string' ? q.question : ''
      const context = typeof q.context === 'string' ? q.context : ''
      const explanation = typeof q.explanation === 'string' ? q.explanation : ''
      const choices = Array.isArray(q.choices) ? q.choices.filter(isNonEmptyString) : []

      // --- 解説 ---
      if (explanation !== '') {
        const sentences = explanation.split('。').length - 1
        if (sentences < 3 || sentences > 5) warn(`解説が${sentences}文（3〜5文にする）`)
      }

      // --- 形式ごと ---
      /** 正解に出てくる金額（問題文か解説に同じ数字があるか確かめる） */
      const answerAmounts: number[] = []
      /** 正解の科目に付いている2027年改定ラベルのうち、いちばん強いもの */
      let labelFromAccounts: { label: Label; account: string } | null = null

      if (q.type === 'journal') {
        const answer = q.answer
        if (!isRecord(answer)) {
          error('answer がない')
        } else {
          for (const k of Object.keys(answer)) {
            if (k !== 'debit' && k !== 'credit') error(`answer に知らない項目「${k}」がある`)
          }
          const answerAccounts = new Set<string>()
          const totals: Record<'debit' | 'credit', number> = { debit: 0, credit: 0 }
          const accountsBySide: Record<'debit' | 'credit', Set<string>> = {
            debit: new Set(),
            credit: new Set(),
          }
          let linesOk = true

          for (const side of ['debit', 'credit'] as const) {
            const sideName = side === 'debit' ? '借方' : '貸方'
            const lines = answer[side]
            if (!Array.isArray(lines) || lines.length === 0) {
              error(`正解の${sideName}が空`)
              linesOk = false
              continue
            }
            if (lines.length > MAX_LINES_PER_SIDE) {
              warn(`正解の${sideName}が${lines.length}行（本試験の解答欄は${MAX_LINES_PER_SIDE}行）`)
            }
            for (const line of lines as unknown[]) {
              if (
                !isRecord(line) ||
                !isNonEmptyString(line.account) ||
                typeof line.amount !== 'number'
              ) {
                error(`正解の${sideName}に、account と amount がそろっていない行がある`)
                linesOk = false
                continue
              }
              for (const k of Object.keys(line)) {
                if (k !== 'account' && k !== 'amount') error(`正解の行に知らない項目「${k}」がある`)
              }
              const { account, amount } = line
              if (!Number.isSafeInteger(amount) || amount <= 0) {
                error(`正解の${sideName}「${account}」の金額が正の整数でない（${amount}）`)
                linesOk = false
              } else {
                totals[side] += amount
                answerAmounts.push(amount)
              }
              if (accountsBySide[side].has(account)) {
                error(`正解の${sideName}に「${account}」が2回ある（1行にまとめる）`)
              }
              accountsBySide[side].add(account)
              answerAccounts.add(account)
            }
          }

          if (linesOk && totals.debit !== totals.credit) {
            error(
              `貸借が一致しない（借方 ${yen(totals.debit)} ／ 貸方 ${yen(totals.credit)}）`,
            )
          }
          for (const account of new Set([...answerAccounts, ...choices])) {
            if (accountByName.has(account)) continue
            const canonical = aliasOf.get(account)
            error(
              canonical !== undefined
                ? `「${account}」は別名。正式な科目名「${canonical}」を使う`
                : `「${account}」が勘定科目マスタ（data/accounts.json）にない`,
            )
          }
          for (const account of answerAccounts) {
            if (!choices.includes(account)) error(`正解の科目「${account}」が choices にない`)
            if (explanation !== '' && !explanation.includes(account)) {
              warn(`正解の科目「${account}」が解説に出てこない`)
            }
            const label = accountByName.get(account)?.label ?? null
            if (label !== null && labelRank(label) > labelRank(labelFromAccounts?.label)) {
              labelFromAccounts = { label, account }
            }
          }
          if (new Set(choices).size !== choices.length) error('choices に同じ科目が2回ある')
          const expectedCount = JOURNAL_CHOICE_COUNT[String(q.field)]
          if (expectedCount !== undefined && choices.length !== expectedCount) {
            error(
              `choices が${choices.length}個（${q.field === 'industrial' ? '工業簿記' : '商業簿記'}の仕訳は${expectedCount}個）`,
            )
          }
          if (choices.length > 0 && choices.every((c) => answerAccounts.has(c))) {
            warn('choices にダミーの科目がない')
          }
        }
      } else if (q.type === 'numeric') {
        if (choices.length > 0) error('数値問題の choices は空配列にする')
        const answer = q.answer
        if (!isRecord(answer) || !Array.isArray(answer.values) || answer.values.length === 0) {
          error('answer.values がない')
        } else {
          for (const k of Object.keys(answer)) {
            if (k !== 'values') error(`answer に知らない項目「${k}」がある`)
          }
          const textNumbers = numbersInText(`${question}\n${context}`)
          const labels = new Set<string>()
          for (const item of answer.values as unknown[]) {
            if (!isRecord(item) || !isNonEmptyString(item.label)) {
              error('answer.values に label のない値がある')
              continue
            }
            const label = item.label
            for (const k of Object.keys(item)) {
              if (!VALUE_KEYS.includes(k)) error(`「${label}」に知らない項目「${k}」がある`)
            }
            if (labels.has(label)) error(`label「${label}」が重複している`)
            labels.add(label)
            if (item.unit !== undefined && !isNonEmptyString(item.unit)) {
              error(`「${label}」の unit が空`)
            }
            if (item.direction !== undefined && !DIRECTIONS.includes(item.direction as string)) {
              error(`「${label}」の direction が正しくない（${String(item.direction)}）`)
            }
            const value = item.value
            if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
              error(
                `「${label}」の value が0以上の整数でない（マイナスは direction の 損・借方 などで表す）`,
              )
              continue
            }
            answerAmounts.push(value)

            if (item.formula !== undefined) {
              if (typeof item.formula !== 'string') {
                error(`「${label}」の formula が文字列でない`)
                continue
              }
              const result = evaluateFormula(item.formula)
              if (!result.ok) {
                error(`「${label}」の formula が計算できない：${result.error}`)
                continue
              }
              if (!fractionEquals(result.value, fractionFromInteger(value))) {
                error(
                  `「${label}」の value（${yen(value)}）が formula の計算結果（${fractionToString(result.value)}）と違う`,
                )
              }
              for (const literal of result.literals) {
                const parsed = parseDecimal(literal)
                if (!parsed) continue
                const isSmallCount = parsed.d === 1n && parsed.n <= 12n
                if (!isSmallCount && !textNumbers.has(key(parsed))) {
                  warn(
                    `「${label}」の formula の数字 ${literal} が問題文に出てこない（写し間違いでないか確認）`,
                  )
                }
              }
            }
          }
        }
      } else if (q.type === 'choice') {
        const answer = q.answer
        if (choices.length < 2) error('択一問題の choices は2つ以上にする')
        if (new Set(choices).size !== choices.length) error('choices に同じ選択肢が2回ある')
        if (!isRecord(answer) || !isNonEmptyString(answer.choice)) {
          error('answer.choice がない')
        } else {
          for (const k of Object.keys(answer)) {
            if (k !== 'choice') error(`answer に知らない項目「${k}」がある`)
          }
          if (!choices.includes(answer.choice)) {
            error('answer.choice が choices のどれとも一致しない')
          }
        }
      }

      // --- 正解の金額が、問題文か解説に出てくるか（正解と解説の食い違いを見つける） ---
      if (answerAmounts.length > 0 && explanation !== '') {
        const allNumbers = numbersInText(`${question}\n${context}\n${explanation}`)
        for (const amount of new Set(answerAmounts)) {
          if (!allNumbers.has(key(fractionFromInteger(amount)))) {
            warn(`正解の数字 ${yen(amount)} が問題文にも解説にも出てこない（食い違いがないか確認）`)
          }
        }
      }

      // --- 2027年改定ラベル ---
      if (q.revision2027 === null || LABELS.includes(q.revision2027 as string)) {
        const searchText =
          q.type === 'choice' ? `${question}\n${context}\n${choices.join('\n')}` : `${question}\n${context}`
        let labelFromKeywords: { label: Label; word: string } | null = null
        for (const rule of LABEL_KEYWORDS) {
          if (rule.commercialOnly && q.field !== 'commercial') continue
          const m = rule.pattern.exec(searchText)
          if (m && labelRank(rule.label) > labelRank(labelFromKeywords?.label)) {
            labelFromKeywords = { label: rule.label, word: m[0] }
          }
        }
        const rank = labelRank(q.revision2027)
        const fromAccounts = labelFromAccounts as { label: Label; account: string } | null
        if (fromAccounts && rank < labelRank(fromAccounts.label)) {
          error(
            `正解の科目「${fromAccounts.account}」は2027年改定の対象なので、revision2027 を "${fromAccounts.label}" にする`,
          )
        } else if (labelFromKeywords && rank < labelRank(labelFromKeywords.label)) {
          warn(
            `問題文に「${labelFromKeywords.word}」がある。revision2027 を "${labelFromKeywords.label}" にしなくてよいか確認`,
          )
        } else if (rank > 0 && !fromAccounts && !labelFromKeywords) {
          warn(`revision2027 が "${String(q.revision2027)}" だが、理由になる科目や言葉が見当たらない`)
        }
      }
    })
  }

  for (const [groupId, group] of groups) {
    if (group.count === 1) {
      issues.push({
        level: 'warning',
        file: group.file,
        message: `グループ ${groupId} の問題が1問しかない（groupId の打ち間違いでないか確認）`,
      })
    }
  }
  for (const [abbr, topics] of topicsByAbbr) {
    if (topics.size > 1) {
      issues.push({
        level: 'warning',
        file: 'data/questions',
        message: `IDの略号 ${abbr} が複数の論点で使われている（${[...topics].join('、')}）`,
      })
    }
  }
  for (const [topic, abbrs] of abbrsByTopic) {
    if (abbrs.size > 1) {
      issues.push({
        level: 'warning',
        file: 'data/questions',
        message: `論点 ${topic} の中でIDの略号がそろっていない（${[...abbrs].join('、')}）`,
      })
    }
  }

  return issues
}

function validateMeta(q: Record<string, unknown>, error: (message: string) => void): void {
  const meta = q.meta
  if (!isRecord(meta)) {
    error('meta がない')
    return
  }
  for (const k of Object.keys(meta)) {
    if (!META_KEYS.includes(k)) error(`meta に知らない項目「${k}」がある`)
  }
  const createdOk = isDateString(meta.createdAt)
  const updatedOk = isDateString(meta.updatedAt)
  if (!createdOk) error('meta.createdAt は YYYY-MM-DD の日付にする')
  if (!updatedOk) error('meta.updatedAt は YYYY-MM-DD の日付にする')
  const revOk = typeof meta.rev === 'number' && Number.isInteger(meta.rev) && meta.rev >= 1
  if (!revOk) error('meta.rev は 1 以上の整数にする')
  if (!AUTHORS.includes(meta.author as string)) error('meta.author は claude か human にする')

  if (createdOk && updatedOk) {
    const created = meta.createdAt as string
    const updated = meta.updatedAt as string
    if (updated < created) error('meta.updatedAt が createdAt より前になっている')
    if (revOk && meta.rev === 1 && updated !== created) {
      error('meta.rev が 1 なのに updatedAt が createdAt と違う（修正したら rev を +1 する）')
    }
  }

  const hasBy = meta.verifiedBy !== undefined
  const hasAt = meta.verifiedAt !== undefined
  if (hasBy && !isNonEmptyString(meta.verifiedBy)) error('meta.verifiedBy が空')
  if (hasAt && !isDateString(meta.verifiedAt)) error('meta.verifiedAt は YYYY-MM-DD の日付にする')

  if (q.status === 'verified') {
    if (!hasBy || !hasAt) {
      error('status が verified なのに meta.verifiedBy / verifiedAt がない')
    } else if (updatedOk && isDateString(meta.verifiedAt) && meta.verifiedAt < (meta.updatedAt as string)) {
      error('最後の修正（updatedAt）のあとに検証されていない。draft に戻してブラインド解き直しをやり直す')
    }
  } else if (q.status === 'draft' && (hasBy || hasAt)) {
    error('status が draft なのに meta.verifiedBy / verifiedAt が残っている（修正したら消す）')
  }
}

// ---- 前回コミットとの比較 ----

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (isRecord(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/**
 * 解き方に影響する中身を文字列にする。
 * status・meta のほか、解説（explanation）と補足（note）も除く：解説・補足だけの直しは答えを変えないので、
 * rev を上げずに（＝復習箱を戻さずに）直してよい（方針書 6章24、2026-12-07）。
 */
function contentOf(question: Record<string, unknown>): string {
  const { status: _status, meta: _meta, explanation: _explanation, note: _note, ...content } = question
  return stableStringify(content)
}

function indexById(files: QuestionFile[]): Map<string, { file: string; q: Record<string, unknown> }> {
  const byId = new Map<string, { file: string; q: Record<string, unknown> }>()
  for (const file of files) {
    if (!Array.isArray(file.data)) continue
    for (const q of file.data as unknown[]) {
      if (isRecord(q) && typeof q.id === 'string' && !byId.has(q.id)) {
        byId.set(q.id, { file: file.path, q })
      }
    }
  }
  return byId
}

function revOf(question: Record<string, unknown>): number {
  return isRecord(question.meta) && typeof question.meta.rev === 'number' ? question.meta.rev : 0
}

/**
 * 前回コミット（baseline）と比べて、出題済みの問題がこっそり変わっていないかを調べる。
 * draft のあいだは自由に直せる。verified / retired になった問題は、消さない・直したら rev を上げる。
 */
export function validateAgainstBaseline(current: QuestionFile[], baseline: QuestionFile[]): Issue[] {
  const issues: Issue[] = []
  const now = indexById(current)
  for (const [id, before] of indexById(baseline)) {
    const after = now.get(id)
    const wasPublished = before.q.status === 'verified' || before.q.status === 'retired'
    if (!after) {
      if (wasPublished) {
        issues.push({
          level: 'error',
          file: before.file,
          id,
          message: '出題済みの問題が消えている（出題をやめるときは消さずに status を retired にする）',
        })
      }
      continue
    }
    const revBefore = revOf(before.q)
    const revAfter = revOf(after.q)
    if (revAfter < revBefore) {
      issues.push({
        level: 'error',
        file: after.file,
        id,
        message: `meta.rev が下がっている（${revBefore} → ${revAfter}）`,
      })
    } else if (wasPublished && revAfter === revBefore && contentOf(before.q) !== contentOf(after.q)) {
      issues.push({
        level: 'error',
        file: after.file,
        id,
        message:
          '出題済みの問題の中身（解説・補足以外）が変わったのに meta.rev が上がっていない（rev を +1、updatedAt を更新、status を draft に戻して再検証）',
      })
    }
  }
  return issues
}
