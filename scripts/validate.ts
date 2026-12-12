// npm run validate：問題データの機械チェック。エラーが1件でもあれば終了コード1（ビルドも止まる）。
import { loadBaseline, loadBaselineJson, loadData, resolveBaselineRef } from './lib/load'
import { countIssues, formatIssues } from './lib/report'
import { SISTERS_PATH, validateSisters, validateSistersAgainstBaseline } from './lib/sisters'
import { validateAgainstBaseline, validateData, validateSetsAgainstBaseline } from './lib/validate'

const data = loadData()
const issues = [...data.parseIssues, ...validateData(data), ...validateSisters(data.sisters, data.files)]

// 比べる相手。ふだんは前回コミット（HEAD）。公開のときは VALIDATE_BASE に push 前のコミットが入る（.github/workflows/deploy.yml）
const baseRef = resolveBaselineRef(process.env.VALIDATE_BASE)
const baseline = baseRef ? loadBaseline(undefined, 'data/questions', baseRef) : null
if (baseline) issues.push(...validateAgainstBaseline(data.files, baseline))
const baselineSets = baseRef ? loadBaseline(undefined, 'data/sets', baseRef) : null
if (baselineSets) issues.push(...validateSetsAgainstBaseline(data.sets, baselineSets))
// 姉妹の組は消さない・組から問題を外さない（比べる相手にファイルがなければ比べない）
if (baseRef) issues.push(...validateSistersAgainstBaseline(data.sisters, loadBaselineJson(SISTERS_PATH, undefined, baseRef)))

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
else if (baseRef && baseRef !== 'HEAD') console.log(`（${baseRef.slice(0, 12)} と比べた）`)
else if (process.env.VALIDATE_BASE) console.log('（VALIDATE_BASE のコミットが読めないので、HEAD と比べた）')
// 公開の自動チェックでは、どのコミットと比べたかを「知らせ」に残す（記録を開かなくても、GitHub の API で確かめられるように。docs/plan.md 6章63）
if (process.env.GITHUB_ACTIONS && baseline) {
  if (baseRef && baseRef !== 'HEAD') console.log(`::notice title=validate::${baseRef.slice(0, 12)} と比べた`)
  else console.log('::warning title=validate::push 前のコミットが読めず、HEAD と比べた（rev を上げ忘れた問題の網が働いていない）')
}

if (errors > 0) {
  console.log('エラーを直してから、もう一度 npm run validate を実行してください。')
  process.exit(1)
}
