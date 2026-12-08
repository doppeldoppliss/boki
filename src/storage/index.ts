// 学習記録の保存口はここ1か所。画面からは `repo` だけを使う。
import { createDexieRepo } from './dexieRepo'
import { createGistSync } from './gistSync'
import type { StudyRepo } from './repo'

export type { StudyRepo } from './repo'

// 端末のあいだの同期（Gist）。★ 本公開で外すときは、ここを `export const repo: StudyRepo = createDexieRepo()` に戻す（docs/plan.md 6章50）
export const gistSync = createGistSync(createDexieRepo(), {
  storage: typeof localStorage === 'undefined' ? null : localStorage,
  fetch: (...args) => fetch(...args),
  autoStart: true,
})

export const repo: StudyRepo = gistSync.repo
