// npm run blind-export：ブラインド解き直し用に、正解・解説を抜いた問題ファイルを書き出す。
//   npm run blind-export                       draft の問題すべて
//   npm run blind-export -- --topic materials  論点をしぼる
//   npm run blind-export -- --id C-FIXED-001,I-MAT-001
//   npm run blind-export -- --status verified  検証済みを解き直す（all で全部）
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import type { Question } from '../src/domain/types'
import { toBlindQuestion } from './lib/blind'
import { loadData } from './lib/load'
import { countIssues, formatIssues } from './lib/report'
import { validateData } from './lib/validate'

const INSTRUCTIONS = [
  'あなたは日商簿記2級の解答者です。questions の問題を、問題文（と context の資料）に書いてあることだけを根拠に、1問ずつ自分で解いてください。',
  '',
  '【守ること】',
  '- data/questions/ 以下のファイル（正解が書いてある）は絶対に読まない・検索しない。docs/ や他の問題関連ファイルも見ない。読んでよいのはこのファイルだけ。',
  '- 金額は必ず検算する（計算にコマンドを使ってよい）。',
  '- 問題文があいまい、条件が足りない、ふさわしい勘定科目が選択肢にない、答えが2通り考えられる、などと感じたら、いちばん妥当と考える答えを書いたうえで、doubt にその内容を具体的に書く。気になる点がなければ doubt は書かない（空文字や「特になし」も書かない）。',
  '',
  '【答えの書き方】',
  '答えは answersFile のパスに、次の形の JSON 配列で書く。id と rev は問題のものをそのまま写す。',
  '- journal（仕訳）：{ "id": "…", "rev": 1, "answer": { "debit": [{ "account": "科目", "amount": 1000 }], "credit": [{ "account": "科目", "amount": 1000 }] } }',
  '  科目は accountChoices の中から選ぶ。金額はカンマなしの整数。同じ側に同じ科目を2回書かない。',
  '- numeric（数値）：{ "id": "…", "rev": 1, "answer": { "values": [{ "label": "asks の label をそのまま", "value": 1000, "direction": "借方" }] } }',
  '  asks のすべてに答える。value は整数。direction は directionOptions がある値だけ、そのどちらかを書く。',
  '- choice（択一）：{ "id": "…", "rev": 1, "answer": { "choice": "choices の文字列をそのまま" } }',
].join('\n')

const { values: args } = parseArgs({
  options: {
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
    { instructions: INSTRUCTIONS, answersFile: args.answers, questions: selected.map(toBlindQuestion) },
    null,
    2,
  )}\n`,
  'utf8',
)
console.log(`${selected.length}問を ${args.out} に書き出しました（答えは ${args.answers} に書かせる）。`)
