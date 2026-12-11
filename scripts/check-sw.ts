// ビルドのあとに、サービスワーカーが端末に保存するファイルの一覧を確かめる（npm run build の最後に動く）。
import { readdirSync, readFileSync } from 'node:fs'
import { missingFromPrecache, precacheEntries, precacheProblems } from './lib/precache'

const source = readFileSync('dist/sw.js', 'utf8')
const problems = [
  ...precacheProblems(source),
  // 分けた JS（コード・問題データ・大問セット）が、1つ残らず保存の一覧に入っているか
  ...missingFromPrecache(source, readdirSync('dist/assets')).map((url) => `${url} が一覧にない（大きさの上限 maximumFileSizeToCacheInBytes を超えていないか）`),
]
if (problems.length > 0) {
  console.error('サービスワーカー（dist/sw.js）に問題があります。このままでは通信のない場所でアプリが開けません。')
  for (const p of problems) console.error(`- ${p}`)
  process.exit(1)
}
console.log(`サービスワーカー：端末に保存するファイル ${precacheEntries(source).length} 件、問題なし`)
