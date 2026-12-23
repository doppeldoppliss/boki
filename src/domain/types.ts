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
  /** 任意：もとの資料が同じ問いのグループID。続けて出さないために使う（docs/plan.md 6章51） */
  groupId?: string
  /** 任意：資料。その問いに関わる所と、引っかけだけを書く（グループの中でちがってよい。docs/plan.md 6章93） */
  context?: string
}

export interface JournalLine {
  account: string
  /** カンマなしの整数（円） */
  amount: number
}

/** 仕訳の正解。借方・貸方とも空なら「仕訳なし」（docs/plan.md 6章58。choices に「仕訳なし」を入れた一問一答だけ） */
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

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

/** 採点に使う問題の中身。一問一答の問題（Question）も、大問セットの中の問い（SetQuestion）もこの形を満たす */
export type QuestionCore = DistributiveOmit<Question, 'status' | 'meta'>

// ---- 大問セット・模試（docs/spec.md「大問セットと模試」、docs/plan.md 6章28） ----

/** 本試験の大問。第4問は (1) 仕訳と (2) 計算に分ける。domain/examPart.ts の ExamPart と同じ */
export type SetPart = '1' | '2' | '3' | '4-1' | '4-2' | '5'

/** 大問セットの中の問い。status・meta はセットでまとめて持つ。ID は「<セットのID>-<2けたの連番>」 */
export type SetQuestion = QuestionCore

/** 資料の試算表の1行。金額は借方か貸方のどちらか一方 */
export interface TrialBalanceRow {
  account: string
  debit?: number
  credit?: number
}

/** 資料。試算表・箇条書き・文 */
export type SetMaterial =
  | { kind: 'trialBalance'; title: string; rows: TrialBalanceRow[] }
  | { kind: 'list'; title: string; items: string[] }
  | { kind: 'text'; title?: string; text: string }

/** 答案の様式の1行：区分の見出し／印刷済みの金額／空欄 */
export type SheetRow =
  | { heading: string }
  | {
      label: string
      /** 印刷済みの金額 */
      fixed: number
      /** 金額の前に △ を印刷する（差し引く行） */
      minus?: boolean
    }
  | {
      label: string
      /** 空欄が指す答え。「<問いのID>#<values の番号>」（数値問題の何番目の値か） */
      blank: string
      minus?: boolean
      /** 任意。この行の金額になる勘定（validate が整理仕訳から計算し直すときに使う。例：現金預金＝現金＋普通預金） */
      accounts?: string[]
    }

/** 答案の様式（貸借対照表・損益計算書など）。なければ問いを順に並べる */
export interface AnswerSheet {
  title: string
  rows: SheetRow[]
}

/** 作問用の仕訳（決算整理など）。解説のあとに見せ、validate の計算し直しに使う */
export interface SetWorking {
  title: string
  entry: JournalAnswer
}

export interface ExamSet {
  /** 例：S3-001（練習用）、S3-101（模試用）。S＋大問（1・2・3・41・42・5）＋3けたの連番 */
  id: string
  part: SetPart
  title: string
  /** 中の問いのラベルをまとめたもの（1つでも removed2027 があれば removed2027、なければ changed2027 があれば changed2027） */
  revision2027: Revision2027
  status: QuestionStatus
  meta: QuestionMeta
  /** 問題の指示（会計期間、端数の扱いなど） */
  instructions: string
  materials: SetMaterial[]
  sheet?: AnswerSheet
  questions: SetQuestion[]
  workings?: SetWorking[]
  /** 大問全体の解き方（長くてよい） */
  explanation: string
}

/** 模試1回分。本試験の順に大問セットを6つ並べる */
export interface MockExam {
  /** 例：MOCK-01 */
  id: string
  title: string
  minutes: number
  /** 大問セットのID（第1問・第2問・第3問・第4問(1)・第4問(2)・第5問の順） */
  sets: string[]
}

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
