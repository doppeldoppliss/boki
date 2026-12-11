// 画面のコードが守る決まりを、ファイルの文字から確かめる（型では防げない取りちがえの網）
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

function sourceFiles(dir: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) found.push(...sourceFiles(full))
    else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.test.ts')) found.push(full.split(path.sep).join('/'))
  }
  return found.sort()
}

const screenFiles = ['src/screens', 'src/components', 'src/hooks'].flatMap(sourceFiles)
const hits = (pattern: RegExp): string[] => screenFiles.filter((file) => pattern.test(readFileSync(file, 'utf8')))

describe('画面のコードの決まり', () => {
  it('画面のファイルが見つかる（フォルダの名前が変わったら、このテストも直す）', () => {
    expect(screenFiles.length).toBeGreaterThan(20)
  })

  it('出題は beginEndless / chooseNext で選ぶ（startEndless / pickNext を直接呼ぶと、姉妹の組・正解済みの渡し忘れに気づけない）', () => {
    expect(hits(/\b(startEndless|pickNext)\s*\(/)).toEqual([])
  })

  it('保存は src/storage を通す（画面から Dexie・localStorage・indexedDB を直接さわらない）', () => {
    expect(hits(/from 'dexie'|\blocalStorage\b|\bindexedDB\b/)).toEqual([])
  })
})
