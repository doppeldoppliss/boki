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
import { PART_ORDER, isMockSetId, partName, partOfSetId, partPoints } from '../../src/domain/examScore'
import type { SetPart } from '../../src/domain/types'
import { NO_ENTRY, NO_ENTRY_INSTRUCTION } from '../../src/domain/scoring'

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
  /** 大問セット（data/sets/<drill|mock>/<セットID>.json。1ファイル＝1セット） */
  sets?: QuestionFile[]
  /** 模試（data/mocks/<模試ID>.json） */
  mocks?: QuestionFile[]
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

/** 同じ資料の問いの中で、ほかの問いや出る順番に触れる言い方（同じ資料の問いはばらばらに出る。docs/plan.md 6章51） */
const ORDER_WORDS = /前の問い?|次の問い?|別の問い?|ほかの問い|他の問い|前問|先ほど|さきほど|上で求め|[（(][1-9１-９][)）]で求め|問[1-9１-９]で求め/

function orderWord(text: unknown): string | undefined {
  return typeof text === 'string' ? ORDER_WORDS.exec(text)?.[0] : undefined
}

const FIELD_NAMES = { question: '問題文', explanation: '解説', note: '補足' } as const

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

      // --- 一問一答だけの項目（状態・資料のグループ・置き場所・meta） ---
      if (!STATUSES.includes(q.status as string)) error(`status が正しくない（${String(q.status)}）`)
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
        for (const field of ['question', 'explanation', 'note'] as const) {
          const word = orderWord(q[field])
          if (word !== undefined) {
            warn(`${FIELD_NAMES[field]}に「${word}」がある（同じ資料の問いはばらばらに出るので、ほかの問いや順番に触れない。6章51）`)
          }
        }
      }
      if (pathMatch && isNonEmptyString(q.topic)) {
        if (pathMatch[1] !== q.field) error(`field が置き場所（${pathMatch[1]}/）と合っていない`)
        if (pathMatch[2] !== q.topic) error(`topic が置き場所（${pathMatch[2]}.json）と合っていない`)
      }
      validateMeta(q, error)

      checkQuestionContent(q, {
        error,
        warn,
        accountByName,
        aliasOf,
        topicById,
        contextText: typeof q.context === 'string' ? q.context : '',
        sentences: [3, 5],
        allowNoEntry: true,
      })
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

  validateSets(input, issues, { accountByName, aliasOf, topicById })
  return issues
}

interface ContentEnv {
  error: (message: string) => void
  warn: (message: string) => void
  accountByName: Map<string, AccountInfo>
  aliasOf: Map<string, string>
  topicById: Map<string, TopicInfo>
  /** 問題文のほかに数字を探す資料（一問一答の context、大問セットの資料） */
  contextText: string
  /** 解説の文の数の範囲 */
  sentences: [number, number]
  /** 「仕訳なし」を勘定科目の選択肢に入れてよいか（一問一答だけ。大問まるごと・模試は本試験どおり入れない。docs/plan.md 6章58） */
  allowNoEntry: boolean
}

/** 問題の中身（形式・選択肢・正解・解説・2027年改定ラベル）のチェック。一問一答の問題と、大問セットの中の問いで共通 */
function checkQuestionContent(q: Record<string, unknown>, env: ContentEnv): void {
  const { error, warn, accountByName, aliasOf, topicById } = env
  if (!TYPES.includes(q.type as string)) error(`type が正しくない（${String(q.type)}）`)
  if (!FIELDS.includes(q.field as string)) error(`field が正しくない（${String(q.field)}）`)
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
  if (!Array.isArray(q.choices) || !q.choices.every(isNonEmptyString)) {
    error('choices は文字列の配列にする')
  }
  // --- 論点 ---
  if (!isNonEmptyString(q.topic)) {
    error('topic がない')
  } else {
    const topic = topicById.get(q.topic)
    if (!topic) error(`topic「${q.topic}」が data/topics.json にない`)
    else if (topic.field !== q.field) error(`topic「${q.topic}」は ${topic.field} の論点`)
  }

  const question = typeof q.question === 'string' ? q.question : ''
  const context = env.contextText
  const explanation = typeof q.explanation === 'string' ? q.explanation : ''
  const choices = Array.isArray(q.choices) ? q.choices.filter(isNonEmptyString) : []

  // --- 解説 ---
  if (explanation !== '') {
    const sentences = explanation.split('。').length - 1
    if (sentences < env.sentences[0] || sentences > env.sentences[1]) {
      warn(`解説が${sentences}文（${env.sentences[0]}〜${env.sentences[1]}文にする）`)
    }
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
      // 正解が「仕訳なし」：借方・貸方とも空（docs/plan.md 6章58）
      const noEntry = Array.isArray(answer.debit) && answer.debit.length === 0 && Array.isArray(answer.credit) && answer.credit.length === 0
      if (noEntry) {
        if (!choices.includes(NO_ENTRY)) error(`正解の借方・貸方が空（「仕訳なし」が正解なら、choices に「${NO_ENTRY}」を入れる）`)
        if (explanation !== '' && !explanation.includes(NO_ENTRY)) warn(`正解が「${NO_ENTRY}」なのに、解説に「${NO_ENTRY}」が出てこない`)
      }

      for (const side of ['debit', 'credit'] as const) {
        if (noEntry) break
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
          if (account === NO_ENTRY) error(`正解の行に「${NO_ENTRY}」は書かない（「仕訳なし」が正解なら、借方・貸方とも空にする）`)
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
      if (choices.includes(NO_ENTRY)) {
        if (!env.allowNoEntry) error(`大問まるごと・模試の仕訳の choices に「${NO_ENTRY}」は入れない`)
        else if (!question.includes(NO_ENTRY_INSTRUCTION)) error(`choices に「${NO_ENTRY}」があるときは、問題文に「${NO_ENTRY_INSTRUCTION}」と書く`)
      } else if (question.includes(NO_ENTRY_INSTRUCTION)) {
        error(`問題文に「仕訳なし」の使い方があるのに、choices に「${NO_ENTRY}」がない`)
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
      if (answer.choice === NO_ENTRY) warn(`正解が「${NO_ENTRY}」の問題は、仕訳問題で作る（docs/plan.md 6章58）`)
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

// ---- 大問セット・模試（docs/plan.md 6章28） ----

const SET_KEYS = [
  'id',
  'part',
  'title',
  'revision2027',
  'status',
  'meta',
  'instructions',
  'materials',
  'sheet',
  'questions',
  'workings',
  'explanation',
]
const SET_QUESTION_KEYS = QUESTION_KEYS.filter((k) => !['status', 'meta', 'groupId', 'context'].includes(k))
const SET_FILE_PATTERN = /^data\/sets\/(drill|mock)\/([A-Z0-9-]+)\.json$/
const MOCK_ID_PATTERN = /^MOCK-\d{2}$/
const MOCK_FILE_PATTERN = /^data\/mocks\/([A-Z0-9-]+)\.json$/
/** 大問 → 中の問いが持つべき examSection */
const SECTION_OF_PART: Record<SetPart, number> = { '1': 1, '2': 2, '3': 3, '4-1': 4, '4-2': 4, '5': 5 }

interface SetEnv {
  accountByName: Map<string, AccountInfo>
  aliasOf: Map<string, string>
  topicById: Map<string, TopicInfo>
}

/** 資料を、数字を探すための文にする */
function materialsText(set: Record<string, unknown>): string {
  const parts: string[] = [typeof set.instructions === 'string' ? set.instructions : '']
  if (Array.isArray(set.materials)) {
    for (const m of set.materials as unknown[]) {
      if (!isRecord(m)) continue
      if (typeof m.title === 'string') parts.push(m.title)
      if (m.kind === 'trialBalance' && Array.isArray(m.rows)) {
        for (const r of m.rows as unknown[]) {
          if (!isRecord(r)) continue
          parts.push(`${String(r.account)} ${typeof r.debit === 'number' ? r.debit : ''} ${typeof r.credit === 'number' ? r.credit : ''}`)
        }
      } else if (m.kind === 'list' && Array.isArray(m.items)) {
        parts.push(...(m.items as unknown[]).filter((x): x is string => typeof x === 'string'))
      } else if (m.kind === 'text' && typeof m.text === 'string') {
        parts.push(m.text)
      }
    }
  }
  if (isRecord(set.sheet) && Array.isArray(set.sheet.rows)) {
    for (const r of set.sheet.rows as unknown[]) {
      if (isRecord(r) && typeof r.fixed === 'number') parts.push(`${String(r.label)} ${r.fixed}`)
    }
  }
  return parts.join('\n')
}

/** 仕訳の行の並び（account と正の整数の amount）を調べ、科目ごとの合計を返す */
function checkEntryLines(
  lines: unknown,
  where: string,
  env: SetEnv,
  error: (message: string) => void,
): Map<string, number> | null {
  const totals = new Map<string, number>()
  if (!Array.isArray(lines) || lines.length === 0) {
    error(`${where}が空`)
    return null
  }
  let ok = true
  for (const line of lines as unknown[]) {
    if (!isRecord(line) || !isNonEmptyString(line.account) || typeof line.amount !== 'number') {
      error(`${where}に、account と amount がそろっていない行がある`)
      ok = false
      continue
    }
    if (!Number.isSafeInteger(line.amount) || line.amount <= 0) {
      error(`${where}「${line.account}」の金額が正の整数でない`)
      ok = false
      continue
    }
    if (!env.accountByName.has(line.account)) {
      const canonical = env.aliasOf.get(line.account)
      error(
        canonical !== undefined
          ? `${where}の「${line.account}」は別名。正式な科目名「${canonical}」を使う`
          : `${where}の「${line.account}」が勘定科目マスタにない`,
      )
    }
    totals.set(line.account, (totals.get(line.account) ?? 0) + line.amount)
  }
  return ok ? totals : null
}

function validateSets(input: ValidateInput, issues: Issue[], env: SetEnv): void {
  /** セットID → 大問・置き場所・状態 */
  const setInfo = new Map<string, { part: SetPart; folder: string; status: unknown; file: string }>()

  for (const file of input.sets ?? []) {
    const pathMatch = SET_FILE_PATTERN.exec(file.path)
    const raw = file.data
    const id = isRecord(raw) && typeof raw.id === 'string' ? raw.id : undefined
    const report = (level: IssueLevel, message: string, qid?: string) => {
      const target = qid ?? id
      issues.push({ level, file: file.path, ...(target !== undefined ? { id: target } : {}), message })
    }
    const error = (message: string, qid?: string) => report('error', message, qid)
    const warn = (message: string, qid?: string) => report('warning', message, qid)

    if (!pathMatch) error('置き場所は data/sets/<drill|mock>/<セットID>.json にする')
    if (!isRecord(raw)) {
      error('中身が大問セットのオブジェクトになっていない')
      continue
    }
    const set = raw
    for (const k of Object.keys(set)) {
      if (!SET_KEYS.includes(k)) error(`知らない項目「${k}」がある（項目名の打ち間違い？）`)
    }

    // --- ID・大問・置き場所 ---
    const part = id !== undefined ? partOfSetId(id) : null
    if (id === undefined || part === null) {
      error('id の形が正しくない（例：S3-001、S41-001、S3-101）')
    } else {
      if (set.part !== part) error(`part が id と合っていない（${id} は "${part}"）`)
      if (pathMatch) {
        if (pathMatch[2] !== id) error(`ファイル名（${pathMatch[2]}.json）が id と合っていない`)
        const folder = isMockSetId(id) ? 'mock' : 'drill'
        if (pathMatch[1] !== folder) {
          error(`番号が${folder === 'mock' ? '101以上なので模試用（data/sets/mock/）' : '100以下なので練習用（data/sets/drill/）'}に置く`)
        }
      }
      if (setInfo.has(id)) error(`id が重複している（${setInfo.get(id)?.file} にもある）`)
      else setInfo.set(id, { part, folder: pathMatch?.[1] ?? '', status: set.status, file: file.path })
    }
    if (!STATUSES.includes(set.status as string)) error(`status が正しくない（${String(set.status)}）`)
    if (!isNonEmptyString(set.title)) error('title がない')
    if (!isNonEmptyString(set.instructions)) error('instructions（問題の指示）がない')
    if (!isNonEmptyString(set.explanation)) error('explanation（大問全体の解き方）がない')
    validateMeta(set, error)

    // --- 資料 ---
    /** 試算表の残高（借方をプラス） */
    let balances: Map<string, number> | null = null
    if (!Array.isArray(set.materials)) {
      error('materials（資料）は配列にする')
    } else {
      for (const m of set.materials as unknown[]) {
        if (!isRecord(m)) {
          error('materials にオブジェクトでないものがある')
          continue
        }
        if (m.kind === 'trialBalance') {
          if (!isNonEmptyString(m.title)) error('試算表の title がない')
          if (!Array.isArray(m.rows) || m.rows.length === 0) {
            error('試算表の rows が空')
            continue
          }
          let debit = 0
          let credit = 0
          const tb = new Map<string, number>()
          for (const r of m.rows as unknown[]) {
            if (!isRecord(r) || !isNonEmptyString(r.account)) {
              error('試算表に account のない行がある')
              continue
            }
            const hasDebit = r.debit !== undefined
            const hasCredit = r.credit !== undefined
            const amount = hasDebit ? r.debit : r.credit
            if (hasDebit === hasCredit || typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
              error(`試算表の「${r.account}」は、debit か credit のどちらか一方に正の整数を書く`)
              continue
            }
            if (!env.accountByName.has(r.account)) error(`試算表の「${r.account}」が勘定科目マスタにない`)
            if (tb.has(r.account)) error(`試算表に「${r.account}」が2回ある`)
            if (hasDebit) debit += amount
            else credit += amount
            tb.set(r.account, (tb.get(r.account) ?? 0) + (hasDebit ? amount : -amount))
          }
          if (debit !== credit) {
            error(`試算表の貸借が一致しない（借方 ${yen(debit)} ／ 貸方 ${yen(credit)}）`)
          }
          if (balances === null) balances = tb
        } else if (m.kind === 'list') {
          if (!isNonEmptyString(m.title)) error('箇条書きの資料の title がない')
          if (!Array.isArray(m.items) || m.items.length === 0 || !m.items.every(isNonEmptyString)) {
            error('箇条書きの資料の items は、空でない文字列の配列にする')
          }
        } else if (m.kind === 'text') {
          if (!isNonEmptyString(m.text)) error('文の資料の text がない')
          if (m.title !== undefined && !isNonEmptyString(m.title)) error('文の資料の title が空')
        } else {
          error(`資料の kind が正しくない（${String(m.kind)}。trialBalance・list・text のどれか）`)
        }
      }
    }
    const contextText = materialsText(set)

    // --- 中の問い ---
    const questionById = new Map<string, Record<string, unknown>>()
    let strongestLabel: unknown = null
    if (!Array.isArray(set.questions) || set.questions.length === 0) {
      error('questions（中の問い）が空')
    } else {
      ;(set.questions as unknown[]).forEach((rawQ, index) => {
        const expectedId = id !== undefined ? `${id}-${String(index + 1).padStart(2, '0')}` : undefined
        const qid = isRecord(rawQ) && typeof rawQ.id === 'string' ? rawQ.id : expectedId
        const qError = (message: string) => error(message, qid)
        const qWarn = (message: string) => warn(message, qid)
        if (!isRecord(rawQ)) {
          qError(`${index + 1}問目がオブジェクトになっていない`)
          return
        }
        for (const k of Object.keys(rawQ)) {
          if (!SET_QUESTION_KEYS.includes(k)) qError(`中の問いに使えない項目「${k}」がある（status・meta はセットに書く）`)
        }
        if (rawQ.id !== expectedId) qError(`中の問いの id は「${String(expectedId)}」にする（セットのID＋2けたの連番）`)
        questionById.set(String(rawQ.id), rawQ)
        if (part !== null && isExamSections(rawQ.examSection) && !rawQ.examSection.includes(SECTION_OF_PART[part])) {
          qError(`examSection に ${SECTION_OF_PART[part]} を入れる（このセットは${partName(part)}）`)
        }
        if (labelRank(rawQ.revision2027) > labelRank(strongestLabel)) strongestLabel = rawQ.revision2027
        checkQuestionContent(rawQ, {
          error: qError,
          warn: qWarn,
          accountByName: env.accountByName,
          aliasOf: env.aliasOf,
          topicById: env.topicById,
          contextText,
          sentences: [1, 5],
          allowNoEntry: false,
        })
      })
    }
    if (set.revision2027 !== null && !LABELS.includes(set.revision2027 as string)) {
      error(`revision2027 が正しくない（${String(set.revision2027)}）`)
    } else if (set.revision2027 !== strongestLabel) {
      error(`revision2027 は、中の問いのラベルのうちいちばん強いもの（${String(strongestLabel)}）にする`)
    }

    // --- 大問ごとの形と配点 ---
    const questions = [...questionById.values()]
    if (part !== null && questions.length > 0) {
      const units = questions.reduce(
        (sum, q) => sum + (q.type === 'numeric' && isRecord(q.answer) && Array.isArray(q.answer.values) ? q.answer.values.length : 1),
        0,
      )
      if (part === '1' || part === '4-1') {
        const expected = part === '1' ? 5 : 3
        const field = part === '1' ? 'commercial' : 'industrial'
        if (questions.length !== expected || !questions.every((q) => q.type === 'journal')) {
          error(`${partName(part)}は仕訳問題を${expected}問にする`)
        }
        if (!questions.every((q) => q.field === field)) error(`${partName(part)}の問いは field を ${field} にする`)
      } else if (partPoints(part) % units !== 0) {
        error(`欄の数（${units}）が配点（${partPoints(part)}点）を割り切らない（1欄の点をそろえるため）`)
      }
    }

    // --- 答案の様式 ---
    /** 空欄 → その欄の正解の金額 */
    const blanks = new Map<string, number>()
    if (set.sheet !== undefined) {
      const sheet = set.sheet
      if (!isRecord(sheet) || !isNonEmptyString(sheet.title) || !Array.isArray(sheet.rows) || sheet.rows.length === 0) {
        error('sheet は title と rows（空でない配列）を持つオブジェクトにする')
      } else {
        for (const k of Object.keys(sheet)) if (k !== 'title' && k !== 'rows') error(`sheet に知らない項目「${k}」がある`)
        for (const r of sheet.rows as unknown[]) {
          if (!isRecord(r)) {
            error('sheet.rows にオブジェクトでないものがある')
            continue
          }
          if ('heading' in r) {
            if (!isNonEmptyString(r.heading) || Object.keys(r).length !== 1) error('見出しの行は heading だけにする')
            continue
          }
          for (const k of Object.keys(r)) {
            if (!['label', 'fixed', 'blank', 'minus', 'accounts'].includes(k)) error(`sheet の行に知らない項目「${k}」がある`)
          }
          if (!isNonEmptyString(r.label)) error('sheet の行に label がない')
          if (r.minus !== undefined && typeof r.minus !== 'boolean') error(`「${String(r.label)}」の minus は true か false`)
          if ('fixed' in r === 'blank' in r) {
            error(`「${String(r.label)}」は fixed（印刷済みの金額）か blank（空欄）のどちらか一方にする`)
            continue
          }
          if ('fixed' in r) {
            if (typeof r.fixed !== 'number' || !Number.isSafeInteger(r.fixed) || r.fixed < 0) {
              error(`「${String(r.label)}」の fixed が0以上の整数でない`)
            }
            if (r.accounts !== undefined) error(`「${String(r.label)}」：accounts は空欄の行にだけ書く`)
            continue
          }
          const ref = typeof r.blank === 'string' ? /^(.+)#(\d+)$/.exec(r.blank) : null
          const target = ref ? questionById.get(ref[1] as string) : undefined
          const index = ref ? Number(ref[2]) : -1
          const values = target && target.type === 'numeric' && isRecord(target.answer) && Array.isArray(target.answer.values)
            ? (target.answer.values as unknown[])
            : null
          const value = values?.[index]
          if (!ref || !values || !isRecord(value) || typeof value.value !== 'number') {
            error(`「${String(r.label)}」の blank（${String(r.blank)}）が、中の数値問題の値を指していない（形は「<問いのID>#<番号>」）`)
            continue
          }
          if (blanks.has(r.blank as string)) error(`空欄 ${String(r.blank)} が様式に2回出てくる`)
          blanks.set(r.blank as string, value.value)
          if (r.accounts !== undefined) {
            if (!Array.isArray(r.accounts) || r.accounts.length === 0 || !r.accounts.every(isNonEmptyString)) {
              error(`「${String(r.label)}」の accounts は科目名の配列にする`)
            } else {
              for (const a of r.accounts) if (!env.accountByName.has(a)) error(`「${String(r.label)}」の accounts の「${a}」が勘定科目マスタにない`)
            }
          }
        }
      }
    }

    // --- 作問用の仕訳と、試算表＋仕訳からの計算し直し ---
    if (set.workings !== undefined) {
      if (!Array.isArray(set.workings)) {
        error('workings は配列にする')
      } else {
        const adjusted = new Map(balances ?? [])
        for (const w of set.workings as unknown[]) {
          if (!isRecord(w) || !isNonEmptyString(w.title) || !isRecord(w.entry)) {
            error('workings の各項目は title と entry（借方・貸方）を持つ')
            continue
          }
          const debit = checkEntryLines(w.entry.debit, `仕訳「${w.title}」の借方`, env, error)
          const credit = checkEntryLines(w.entry.credit, `仕訳「${w.title}」の貸方`, env, error)
          if (!debit || !credit) continue
          const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0)
          if (sum(debit) !== sum(credit)) {
            error(`仕訳「${w.title}」の貸借が一致しない（借方 ${yen(sum(debit))} ／ 貸方 ${yen(sum(credit))}）`)
            continue
          }
          for (const [a, amount] of debit) adjusted.set(a, (adjusted.get(a) ?? 0) + amount)
          for (const [a, amount] of credit) adjusted.set(a, (adjusted.get(a) ?? 0) - amount)
        }
        if (balances !== null && isRecord(set.sheet) && Array.isArray(set.sheet.rows)) {
          for (const r of set.sheet.rows as unknown[]) {
            if (!isRecord(r) || typeof r.blank !== 'string' || !Array.isArray(r.accounts)) continue
            const expected = blanks.get(r.blank)
            if (expected === undefined) continue
            const computed = Math.abs(
              (r.accounts as unknown[]).reduce<number>((s, a) => s + (typeof a === 'string' ? (adjusted.get(a) ?? 0) : 0), 0),
            )
            if (computed !== expected) {
              error(
                `「${String(r.label)}」の正解 ${yen(expected)} が、試算表＋workings から計算した ${yen(computed)}（${(r.accounts as string[]).join('＋')}）と違う`,
              )
            }
          }
        }
      }
    } else if (balances !== null && isRecord(set.sheet)) {
      warn('試算表があるのに workings（作問用の仕訳）がない（答案の欄を計算し直せない）')
    }
  }

  // --- 模試 ---
  const usedBy = new Map<string, string>()
  for (const file of input.mocks ?? []) {
    const raw = file.data
    const id = isRecord(raw) && typeof raw.id === 'string' ? raw.id : undefined
    const error = (message: string) => issues.push({ level: 'error', file: file.path, ...(id ? { id } : {}), message })
    const warn = (message: string) => issues.push({ level: 'warning', file: file.path, ...(id ? { id } : {}), message })
    const pathMatch = MOCK_FILE_PATTERN.exec(file.path)
    if (!pathMatch) error('置き場所は data/mocks/<模試ID>.json にする')
    if (!isRecord(raw)) {
      error('中身が模試のオブジェクトになっていない')
      continue
    }
    for (const k of Object.keys(raw)) if (!['id', 'title', 'minutes', 'sets'].includes(k)) error(`知らない項目「${k}」がある`)
    if (id === undefined || !MOCK_ID_PATTERN.test(id)) error('id の形が正しくない（例：MOCK-01）')
    else if (pathMatch && pathMatch[1] !== id) error(`ファイル名（${pathMatch[1]}.json）が id と合っていない`)
    if (!isNonEmptyString(raw.title)) error('title がない')
    if (raw.minutes !== 90) warn(`minutes が ${String(raw.minutes)}（本試験は90分）`)
    if (!Array.isArray(raw.sets) || raw.sets.length !== PART_ORDER.length) {
      error(`sets は大問セット${PART_ORDER.length}つ（第1問・第2問・第3問・第4問(1)・第4問(2)・第5問の順）にする`)
      continue
    }
    ;(raw.sets as unknown[]).forEach((setId, i) => {
      const info = typeof setId === 'string' ? setInfo.get(setId) : undefined
      if (!info) {
        error(`sets の ${i + 1} 番目（${String(setId)}）の大問セットがない`)
        return
      }
      const expectedPart = PART_ORDER[i] as SetPart
      if (info.part !== expectedPart) error(`sets の ${i + 1} 番目は${partName(expectedPart)}のセットにする（${String(setId)} は${partName(info.part)}）`)
      if (info.folder !== 'mock') error(`${String(setId)} は練習用のセット。模試には data/sets/mock/ のセットだけを使う`)
      if (info.status !== 'verified') warn(`${String(setId)} がまだ verified でない（全部 verified になるまで、アプリに模試は出ない）`)
      const other = usedBy.get(String(setId))
      if (other !== undefined) error(`${String(setId)} は ${other} でも使われている（模試どうしで大問を使い回さない）`)
      else usedBy.set(String(setId), String(id))
    })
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

/**
 * 大問セットの中身のうち、解き方に影響するもの（状態・meta・全体の解説・作問用の仕訳・中の問いの解説と補足を除く）。
 * 解説だけの直しは rev を上げずにしてよい（6章24と同じ考え方）。
 */
function setContentOf(set: Record<string, unknown>): string {
  const {
    status: _status,
    meta: _meta,
    explanation: _explanation,
    workings: _workings,
    questions,
    ...content
  } = set
  const qs = Array.isArray(questions)
    ? (questions as unknown[]).map((q) => {
        if (!isRecord(q)) return q
        const { explanation: _e, note: _n, ...rest } = q
        return rest
      })
    : questions
  return stableStringify({ ...content, questions: qs })
}

/** 前回コミットと比べて、出題済み（verified・retired）の大問セットがこっそり変わっていないか */
export function validateSetsAgainstBaseline(current: QuestionFile[], baseline: QuestionFile[]): Issue[] {
  const issues: Issue[] = []
  const index = (files: QuestionFile[]) => {
    const byId = new Map<string, { file: string; s: Record<string, unknown> }>()
    for (const f of files) {
      if (isRecord(f.data) && typeof f.data.id === 'string') byId.set(f.data.id, { file: f.path, s: f.data })
    }
    return byId
  }
  const now = index(current)
  for (const [id, before] of index(baseline)) {
    const after = now.get(id)
    const wasPublished = before.s.status === 'verified' || before.s.status === 'retired'
    if (!after) {
      if (wasPublished) {
        issues.push({ level: 'error', file: before.file, id, message: '出題済みの大問セットが消えている（やめるときは status を retired にする）' })
      }
      continue
    }
    const revBefore = revOf(before.s)
    const revAfter = revOf(after.s)
    if (revAfter < revBefore) {
      issues.push({ level: 'error', file: after.file, id, message: `meta.rev が下がっている（${revBefore} → ${revAfter}）` })
    } else if (wasPublished && revAfter === revBefore && setContentOf(before.s) !== setContentOf(after.s)) {
      issues.push({
        level: 'error',
        file: after.file,
        id,
        message: '出題済みの大問セットの中身（解説以外）が変わったのに meta.rev が上がっていない（rev を +1、updatedAt を更新、status を draft に戻して再検証）',
      })
    }
  }
  return issues
}
