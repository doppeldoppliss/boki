// npm run validate：問題データの機械チェック。エラーが1件でもあれば終了コード1（ビルドも止まる）。
import { loadBaseline, loadBaselineJson, loadData } from './lib/load'
import { countIssues, formatIssues } from './lib/report'
import { SISTERS_PATH, validateSisters, validateSistersAgainstBaseline } from './lib/sisters'
import { validateAgainstBaseline, validateData, validateSetsAgainstBaseline } from './lib/validate'

const data = loadData()
const issues = [...data.parseIssues, ...validateData(data), ...validateSisters(data.sisters, data.files)]

const baseline = loadBaseline()
if (baseline) issues.push(...validateAgainstBaseline(data.files, baseline))
const baselineSets = loadBaseline(undefined, 'data/sets')
if (baselineSets) issues.push(...validateSetsAgainstBaseline(data.sets, baselineSets))
// 姉妹の組は消さない・組から問題を外さない（前回コミットにファイルがなければ比べない）
issues.push(...validateSistersAgainstBaseline(data.sisters, loadBaselineJson(SISTERS_PATH)))

const statusCount: Record<string, number> = { verified: 0, draft: 0, retired: 0 }
let total = 0
for (const file of data.files) {
  if (!Array.isArray(file.data)) continue
  for (const q of file.data as { status?: unknown }[]) {
    total++
    const status = typeof q?.status === 'string' ? q.status : ''
    if (status in statusCount) statusCount[status] = (statusCount[status] ?? 0) + 1
  }
}

for (const line of formatIssues(issues)) console.log(line)

const { errors, warnings } = countIssues(issues)
console.log(
  `問題 ${total}問（verified ${statusCount.verified} ／ draft ${statusCount.draft} ／ retired ${statusCount.retired}）`,
)
if (Array.isArray(data.sisters) && data.sisters.length > 0) console.log(`姉妹問題の組 ${data.sisters.length}組`)
if (data.sets.length > 0 || data.mocks.length > 0) console.log(`大問セット ${data.sets.length}本、模試 ${data.mocks.length}回`)
console.log(`エラー ${errors}件、警告 ${warnings}件`)
if (!baseline) console.log('（git の前回コミットが読めないので、前回との比較は省略）')

if (errors > 0) {
  console.log('エラーを直してから、もう一度 npm run validate を実行してください。')
  process.exit(1)
}
