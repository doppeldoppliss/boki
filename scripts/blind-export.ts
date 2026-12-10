// npm run blind-export：ブラインド解き直し用に、正解・解説を抜いた問題ファイルを書き出す。
//   npm run blind-export                       draft の問題すべて
//   npm run blind-export -- --topic materials  論点をしぼる
//   npm run blind-export -- --id C-FIXED-001,I-MAT-001
//   npm run blind-export -- --status verified  検証済みを解き直す（all で全部）
//   npm run blind-export -- --sets             大問セット（draft）を書き出す（--id S3-001 でしぼれる）
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { spreadGroups } from '../src/domain/session'
import type { ExamSet, Question } from '../src/domain/types'
import { toBlindQuestion, toBlindSet } from './lib/blind'
import { loadData } from './lib/load'
import { countIssues, formatIssues } from './lib/report'
import { validateData } from './lib/validate'

const INSTRUCTIONS = [
  'あなたは日商簿記2級の解答者です。questions の問題を、問題文（と context の資料）に書いてあることだけを根拠に、1問ずつ自分で解いてください。',
  '',
  '【守ること】',
  '- data/questions/ 以下のファイル（正解が書いてある）は絶対に読まない・検索しない。docs/ や他の問題関連ファイルも見ない。読んでよいのはこのファイルだけ。',
  '- 金額は必ず検算する（計算にコマンドを使ってよい）。',
  '- 同じ context（資料）の問いが複数あっても、アプリでは1問ずつばらばらに、順番も決まらずに出る。1問ごとに、その問いの context と問題文だけで解く。同じ資料のほかの問いの問題文に書いてある条件やヒントを使わない（使わないと決められない問いは、doubt に「この問いだけでは〜が分からない」と書く）。',
  '- 問題文があいまい、条件が足りない、ふさわしい勘定科目が選択肢にない、答えが2通り考えられる、などと感じたら、いちばん妥当と考える答えを書いたうえで、doubt にその内容を具体的に書く。気になる点がなければ doubt は書かない（空文字や「特になし」も書かない）。',
  '',
  '【答えの書き方】',
  '答えは answersFile のパスに、次の形の JSON 配列で書く。id と rev は問題のものをそのまま写す。',
  '- journal（仕訳）：{ "id": "…", "rev": 1, "answer": { "debit": [{ "account": "科目", "amount": 1000 }], "credit": [{ "account": "科目", "amount": 1000 }] } }',
  '  科目は accountChoices の中から選ぶ。金額はカンマなしの整数。同じ側に同じ科目を2回書かない。',
  '  accountChoices に「仕訳なし」があり、仕訳が不要と判断したときは、{ "debit": [{ "account": "仕訳なし" }], "credit": [] } と書く（金額は書かない）。',
  '- numeric（数値）：{ "id": "…", "rev": 1, "answer": { "values": [{ "label": "asks の label をそのまま", "value": 1000, "direction": "借方" }] } }',
  '  asks のすべてに答える。value は整数。direction は directionOptions がある値だけ、そのどちらかを書く。',
  '- choice（択一）：{ "id": "…", "rev": 1, "answer": { "choice": "choices の文字列をそのまま" } }',
].join('\n')

const SET_INSTRUCTIONS = [
  'あなたは日商簿記2級の解答者です。sets の大問を1つずつ、instructions と materials（資料）に書いてあることだけを根拠に、本試験のつもりで自分で解いてください。',
  '',
  '【守ること】',
  '- data/ 以下のファイル（正解が書いてある）は絶対に読まない・検索しない。docs/ や他の問題関連ファイルも見ない。読んでよいのはこのファイルだけ。',
  '- 金額は必ず検算する（計算にコマンドを使ってよい）。貸借対照表・損益計算書なら、合計や利益が合うかも確かめる。',
  '- 資料があいまい、条件が足りない、答えが2通り考えられる、などと感じたら、いちばん妥当と考える答えを書いたうえで、その問いの doubt に内容を具体的に書く。気になる点がなければ doubt は書かない。',
  '',
  '【答案の見方】',
  '- sheet は答案の様式。blank の行が空欄で、「問いのID#番号」は、その問いの asks の何番目（0から）に当たるかを示す。label は答案の行の名前。',
  '- 金額は、差し引く項目（△の付く行）でも正の数で答える。',
  '',
  '【答えの書き方】',
  '答えは answersFile のパスに、すべての大問の問いをまとめた1つの JSON 配列で書く。id は各問いの id、rev は問いに書いてある rev をそのまま写す。',
  '- journal（仕訳）：{ "id": "…", "rev": 1, "answer": { "debit": [{ "account": "科目", "amount": 1000 }], "credit": [{ "account": "科目", "amount": 1000 }] } }',
  '  科目は accountChoices の中から選ぶ。金額はカンマなしの整数。同じ側に同じ科目を2回書かない。',
  '- numeric（数値）：{ "id": "…", "rev": 1, "answer": { "values": [{ "label": "asks の label をそのまま", "value": 1000, "direction": "借方" }] } }',
  '  asks のすべてに答える。value は整数。direction は directionOptions がある値だけ、そのどちらかを書く。',
  '- choice（択一）：{ "id": "…", "rev": 1, "answer": { "choice": "choices の文字列をそのまま" } }',
].join('\n')

const { values: args } = parseArgs({
  options: {
    /** 一問一答ではなく大問セットを書き出す */
    sets: { type: 'boolean', default: false },
    status: { type: 'string', default: 'draft' },
    topic: { type: 'string' },
    id: { type: 'string', multiple: true },
    out: { type: 'string', default: 'blind/questions.json' },
    answers: { type: 'string', default: 'blind/answers.json' },
  },
})

const data = loadData()
const issues = [...data.parseIssues, ...validateData(data)]
if (countIssues(issues).errors > 0) {
  for (const line of formatIssues(issues.filter((i) => i.level === 'error'))) console.log(line)
  console.log('機械チェックのエラーがあります。直してから書き出してください（npm run validate）。')
  process.exit(1)
}

const ids = new Set((args.id ?? []).flatMap((s) => s.split(',')).map((s) => s.trim()))

if (args.sets) {
  // 機械チェックを通っているので、中身は ExamSet の形をしている
  const allSets = data.sets.map((f) => f.data as unknown as ExamSet)
  const selectedSets = allSets.filter((s) =>
    ids.size > 0 ? ids.has(s.id) : args.status === 'all' || s.status === args.status,
  )
  for (const id of ids) {
    if (!allSets.some((s) => s.id === id)) console.log(`注意：${id} という大問セットはありません`)
  }
  if (selectedSets.length === 0) {
    console.log('書き出す大問セットがありません。')
    process.exit(0)
  }
  const outPath = path.resolve(args.out)
  mkdirSync(path.dirname(outPath), { recursive: true })
  writeFileSync(
    outPath,
    `${JSON.stringify({ instructions: SET_INSTRUCTIONS, answersFile: args.answers, sets: selectedSets.map(toBlindSet) }, null, 2)}\n`,
    'utf8',
  )
  const count = selectedSets.reduce((n, s) => n + s.questions.length, 0)
  console.log(`大問セット${selectedSets.length}本（問い${count}）を ${args.out} に書き出しました（答えは ${args.answers} に書かせる）。`)
  process.exit(0)
}

// 機械チェックを通っているので、中身は Question の形をしている
const all = data.files.flatMap((f) => f.data as Question[])
const selected = all.filter((q) => {
  if (ids.size > 0) return ids.has(q.id)
  if (args.topic !== undefined && q.topic !== args.topic) return false
  return args.status === 'all' || q.status === args.status
})

for (const id of ids) {
  if (!all.some((q) => q.id === id)) console.log(`注意：${id} という問題はありません`)
}
if (selected.length === 0) {
  console.log('書き出す問題がありません。')
  process.exit(0)
}

const out = path.resolve(args.out)
mkdirSync(path.dirname(out), { recursive: true })
writeFileSync(
  out,
  `${JSON.stringify(
    // 同じ資料の問いは離して並べる（アプリと同じく1問ずつ読ませる。docs/plan.md 6章51）
    { instructions: INSTRUCTIONS, answersFile: args.answers, questions: spreadGroups(selected).map(toBlindQuestion) },
    null,
    2,
  )}\n`,
  'utf8',
)
console.log(`${selected.length}問を ${args.out} に書き出しました（答えは ${args.answers} に書かせる）。`)
