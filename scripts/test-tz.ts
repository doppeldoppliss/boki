// npm run test:tz：テストを UTC と日本時間の両方で走らせる。
// 学習日の区切り（午前4時）や日付の計算は、時間帯によって動きが変わる。片方だけ通るまちがいを見のがさないため。
import { spawnSync } from 'node:child_process'

for (const tz of ['UTC', 'Asia/Tokyo']) {
  console.log(`\n--- TZ=${tz}`)
  const result = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: { ...process.env, TZ: tz },
  })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
