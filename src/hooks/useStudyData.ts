// 学習記録をまとめて読み込む。画面はこのフックと repo だけを通して記録に触る。
import { useCallback, useEffect, useState } from 'react'
import { studyDay } from '../domain/leitner'
import type { CardState } from '../domain/leitner'
import type { Attempt, ExamAttempt, Flag, SessionState, StudySettings } from '../domain/records'
import { allQuestions, sisterUnits } from '../data'
import { shareSisterCards } from '../domain/sisters'
import { repo } from '../storage'
import { SYNCED_EVENT } from '../storage/gistSync'

/**
 * 復習箱を読み込む。姉妹問題の組は、組の中でいちばん最近解いた問題の状態を組の全問で共有する（docs/plan.md 6章41）。
 * 画面は、保存したままの記録ではなく、この形を使う（出題・数・復習の期日）
 */
export async function loadCards(): Promise<Map<string, CardState>> {
  const list = await repo.getCards()
  return shareSisterCards(allQuestions, new Map(list.map((c) => [c.questionId, c])), sisterUnits)
}

export interface StudyData {
  /** 姉妹問題の組で共有した復習箱（loadCards） */
  cards: Map<string, CardState>
  attempts: Attempt[]
  flags: Flag[]
  settings: StudySettings
  session: SessionState | null
  /** 大問まるごと・模試の記録（ホームの「今週の本数」に使う） */
  examAttempts: ExamAttempt[]
}

export async function loadStudyData(): Promise<StudyData> {
  const [cards, attempts, flags, settings, session, examAttempts] = await Promise.all([
    loadCards(),
    repo.getAttempts(),
    repo.getFlags(),
    repo.getSettings(),
    repo.getSession(),
    repo.getExamAttempts(),
  ])
  return { cards, attempts, flags, settings, session, examAttempts }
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
  // ほかの端末の記録がそろったら読み直す（Gist 同期。★ 本公開で外す。docs/plan.md 6章50）
  useEffect(() => {
    window.addEventListener(SYNCED_EVENT, reload)
    return () => window.removeEventListener(SYNCED_EVENT, reload)
  }, [reload])
  // 開いたまま日付（午前4時）をまたいだら、画面に戻ったときに読み直す（「今日」の数字が前の日のまま残らないように。docs/plan.md 6章90）
  useEffect(() => {
    let day = studyDay(new Date())
    const onReturn = () => {
      const today = studyDay(new Date())
      if (document.visibilityState !== 'visible' || today === day) return
      day = today
      reload()
    }
    document.addEventListener('visibilitychange', onReturn)
    window.addEventListener('focus', onReturn)
    return () => {
      document.removeEventListener('visibilitychange', onReturn)
      window.removeEventListener('focus', onReturn)
    }
  }, [reload])
  return { data, error, reload }
}
