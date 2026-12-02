// 学習記録をまとめて読み込む。画面はこのフックと repo だけを通して記録に触る。
import { useCallback, useEffect, useState } from 'react'
import type { CardState } from '../domain/leitner'
import type { Attempt, Flag, SessionState, StudySettings } from '../domain/records'
import { repo } from '../storage'

export interface StudyData {
  cards: Map<string, CardState>
  attempts: Attempt[]
  flags: Flag[]
  settings: StudySettings
  session: SessionState | null
}

export async function loadStudyData(): Promise<StudyData> {
  const [cards, attempts, flags, settings, session] = await Promise.all([
    repo.getCards(),
    repo.getAttempts(),
    repo.getFlags(),
    repo.getSettings(),
    repo.getSession(),
  ])
  return { cards: new Map(cards.map((c) => [c.questionId, c])), attempts, flags, settings, session }
}

/** data が null のあいだは読み込み中。error は保存領域が使えないときなど */
export function useStudyData(): { data: StudyData | null; error: string | null; reload: () => void } {
  const [data, setData] = useState<StudyData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelled = false
    loadStudyData()
      .then((loaded) => {
        if (!cancelled) setData(loaded)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      cancelled = true
    }
  }, [version])

  const reload = useCallback(() => setVersion((v) => v + 1), [])
  return { data, error, reload }
}
