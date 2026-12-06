// ビルドのあとに、サービスワーカーが端末に保存するファイルの一覧を確かめる（npm run build の最後に動く）。
import { readFileSync } from 'node:fs'
import { precacheEntries, precacheProblems } from './lib/precache'

const source = readFileSync('dist/sw.js', 'utf8')
const problems = precacheProblems(source)
if (problems.length > 0) {
  console.error('サービスワーカー（dist/sw.js）に問題があります。このままでは通信のない場所でアプリが開けません。')
  for (const p of problems) console.error(`- ${p}`)
  process.exit(1)
}
console.log(`サービスワーカー：端末に保存するファイル ${precacheEntries(source).length} 件、問題なし`)
