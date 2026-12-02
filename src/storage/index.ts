// 学習記録の保存口はここ1か所。画面からは `repo` だけを使う。
import { createDexieRepo } from './dexieRepo'
import type { StudyRepo } from './repo'

export type { StudyRepo } from './repo'

export const repo: StudyRepo = createDexieRepo()
