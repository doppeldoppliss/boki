// 問題データのスキーマ。docs/spec.md「問題形式とデータ構造」と docs/plan.md 2章B を正とする。
// ここを変えるときは、必ず仕様書・方針書と data/ 配下の全問題をあわせて直すこと。

export type Field = 'commercial' | 'industrial'

export type QuestionType = 'journal' | 'numeric' | 'choice'

/** 2027年度の出題区分表改定の影響。null は影響なし */
export type Revision2027 = 'removed2027' | 'changed2027' | null

/** draft は出題しない。retired は出題停止（IDは再利用しない） */
export type QuestionStatus = 'draft' | 'verified' | 'retired'

/** 本試験の大問番号。第4問(1)(2)はどちらも 4 */
export type ExamSection = 1 | 2 | 3 | 4 | 5

export type Difficulty = 1 | 2 | 3

export interface QuestionMeta {
  createdAt: string
  updatedAt: string
  /** 修正のたびに +1。記録側でどの版を解いたかを判別する */
  rev: number
  author: 'claude' | 'human'
  verifiedBy?: string
  verifiedAt?: string
}

interface QuestionBase {
  /** 例: C-FIXED-001。一度使ったIDは変えない・再利用しない */
  id: string
  field: Field
  /** data/topics.json の id */
  topic: string
  examSection: ExamSection[]
  revision2027: Revision2027
  status: QuestionStatus
  difficulty: Difficulty
  question: string
  /** journal: 勘定科目の選択肢 / choice: 選択肢 / numeric: 空配列 */
  choices: string[]
  /** 解説（3〜5文） */
  explanation: string
  /** 関連論点のメモ */
  note: string
  meta: QuestionMeta
  /** 任意：1つの資料から複数問を解く形（第2問・第3問）のグループID。MVPでは未使用 */
  groupId?: string
  /** 任意：グループ内で共通の資料。MVPでは未使用 */
  context?: string
}

export interface JournalLine {
  account: string
  /** カンマなしの整数（円） */
  amount: number
}

export interface JournalAnswer {
  debit: JournalLine[]
  credit: JournalLine[]
}

/** 数値と一緒に答えさせる「向き」 */
export type Direction = '借方' | '貸方' | '益' | '損'

/** 画面で向きを選ばせるときの組 */
export const DIRECTION_PAIRS: Record<Direction, [Direction, Direction]> = {
  借方: ['借方', '貸方'],
  貸方: ['借方', '貸方'],
  益: ['益', '損'],
  損: ['益', '損'],
}

export interface NumericValue {
  label: string
  value: number
  unit?: string
  /** 任意。数字と + - * / ( ) だけの式。validate で評価して value と一致を確認する */
  formula?: string
  /** 任意。借方/貸方、益/損 も答えさせる */
  direction?: Direction
}

export interface NumericAnswer {
  values: NumericValue[]
}

export interface ChoiceAnswer {
  /** 正解の選択肢の文字列（choices のどれか） */
  choice: string
}

export interface JournalQuestion extends QuestionBase {
  type: 'journal'
  answer: JournalAnswer
}

export interface NumericQuestion extends QuestionBase {
  type: 'numeric'
  answer: NumericAnswer
}

export interface ChoiceQuestion extends QuestionBase {
  type: 'choice'
  answer: ChoiceAnswer
}

export type Question = JournalQuestion | NumericQuestion | ChoiceQuestion

// ---- マスタ ----

export type AccountCategory =
  | 'asset'
  | 'contra-asset' // 貸倒引当金・減価償却累計額などの評価勘定
  | 'liability'
  | 'equity'
  | 'revenue'
  | 'expense'
  | 'cost' // 工業簿記の原価勘定・原価差異
  | 'other' // 損益・本店・支店・未決算など

export interface Account {
  name: string
  category: AccountCategory
  /** 許容される別名（標準・許容勘定科目表の許容科目など） */
  aliases?: string[]
  revision2027?: Exclude<Revision2027, null>
}

export interface Topic {
  id: string
  field: Field
  name: string
  /** 仕様書の論点表の行（まとまり） */
  group: string
  examSections: ExamSection[]
}
