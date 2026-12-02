// チェック結果を端末に表示するための整形
import type { Issue } from './validate'

/** ファイルごとにまとめて、エラー → 警告の順に並べた表示用の行を返す */
export function formatIssues(issues: Issue[]): string[] {
  const byFile = new Map<string, Issue[]>()
  for (const issue of issues) {
    if (!byFile.has(issue.file)) byFile.set(issue.file, [])
    byFile.get(issue.file)?.push(issue)
  }
  const lines: string[] = []
  for (const [file, list] of byFile) {
    lines.push(file)
    const sorted = [...list].sort((a, b) => Number(b.level === 'error') - Number(a.level === 'error'))
    for (const issue of sorted) {
      const mark = issue.level === 'error' ? '[エラー]' : '[警告]  '
      lines.push(`  ${mark} ${issue.id !== undefined ? `${issue.id}  ` : ''}${issue.message}`)
    }
    lines.push('')
  }
  return lines
}

export function countIssues(issues: Issue[]): { errors: number; warnings: number } {
  const errors = issues.filter((i) => i.level === 'error').length
  return { errors, warnings: issues.length - errors }
}
