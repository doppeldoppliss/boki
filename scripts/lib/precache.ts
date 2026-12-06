// ビルドでできたサービスワーカー（dist/sw.js）が、端末に保存するファイルの一覧を正しく持っているかを調べる。
// 一覧がおかしいとサービスワーカーがエラーになり、通信のない場所でアプリが開けなくなる。

export interface PrecacheEntry {
  url: string
  /** ファイル名に版が入っているもの（assets/index-xxxx.js など）は null */
  revision: string | null
}

/** sw.js の中の、保存するファイルの一覧を取り出す */
export function precacheEntries(swSource: string): PrecacheEntry[] {
  const entries: PrecacheEntry[] = []
  for (const m of swSource.matchAll(/\{url:"([^"]+)",revision:(null|"([^"]*)")\}/g)) {
    entries.push({ url: m[1] as string, revision: m[3] ?? null })
  }
  return entries
}

/** 問題点を文で返す。問題がなければ空の配列 */
export function precacheProblems(swSource: string): string[] {
  const entries = precacheEntries(swSource)
  const problems: string[] = []
  if (entries.length === 0) problems.push('保存するファイルの一覧が見つからない')

  // 同じファイルが版ちがいで2回あると、サービスワーカーが「conflicting entries」のエラーで止まる
  const revisions = new Map<string, Set<string | null>>()
  for (const e of entries) {
    const set = revisions.get(e.url) ?? new Set()
    set.add(e.revision)
    revisions.set(e.url, set)
  }
  for (const [url, set] of revisions) {
    if (set.size > 1) problems.push(`${url} が版ちがいで ${set.size} 回登録されている`)
  }

  const has = (pattern: RegExp) => entries.some((e) => pattern.test(e.url))
  if (!has(/^index\.html$/)) problems.push('index.html が一覧にない')
  if (!has(/^assets\/.+\.js$/)) problems.push('アプリ本体（assets/*.js）が一覧にない')
  if (!has(/^assets\/.+\.css$/)) problems.push('スタイル（assets/*.css）が一覧にない')
  return problems
}
