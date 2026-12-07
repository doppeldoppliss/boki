import { useEffect, useRef, useState } from 'react'

/** 読み込み直したことを、読み込み直したあとの画面に伝える印（このタブの中だけ） */
const UPDATED_KEY = 'boki2.updated'

/**
 * 公開版を更新したとき、新しい版がすぐ使われるようにする。
 * サービスワーカーは新しい版を裏で受け取って入れ替わるが、開いている画面は古いままなので、
 * 入れ替わったら（controllerchange）読み込み直す。ただし、いま見ている画面を急に消さないよう、
 * 画面を移ったとき（pathname が変わったとき）か、アプリが裏に回ったときまで待つ。
 * 解いている途中（playing）は、解く画面を出るまで待つ。画面に戻ってきたときにも、新しい版がないか確かめる。
 * 戻り値は、新しい版に読み込み直した直後か（数秒だけ「新しい版にしました」を出すのに使う）。
 */
export function useAppUpdate(playing: boolean, pathname: string): boolean {
  const [readyAt, setReadyAt] = useState<string | null>(null)
  const pathRef = useRef(pathname)
  pathRef.current = pathname
  const playingRef = useRef(playing)
  playingRef.current = playing

  const [updated, setUpdated] = useState(() => {
    try {
      const flag = sessionStorage.getItem(UPDATED_KEY) === '1'
      sessionStorage.removeItem(UPDATED_KEY)
      return flag
    } catch {
      return false
    }
  })
  useEffect(() => {
    if (!updated) return
    const t = window.setTimeout(() => setUpdated(false), 4000)
    return () => window.clearTimeout(t)
  }, [updated])

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const sw = navigator.serviceWorker
    // 初めて開いたとき（まだサービスワーカーが働いていない）は、入れ替わっても読み込み直さない
    const hadController = sw.controller !== null
    const onChange = () => {
      if (hadController) setReadyAt(pathRef.current)
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') void sw.getRegistration().then((r) => r?.update())
    }
    sw.addEventListener('controllerchange', onChange)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      sw.removeEventListener('controllerchange', onChange)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  useEffect(() => {
    if (readyAt === null || playing) return
    const reload = () => {
      try {
        sessionStorage.setItem(UPDATED_KEY, '1')
      } catch {
        // 印が残せなくても、読み込み直しはする
      }
      window.location.reload()
    }
    // 画面を移ったら（解く画面を出たときも）読み込み直す
    if (pathname !== readyAt) {
      reload()
      return
    }
    // 同じ画面にいるあいだは、アプリが裏に回ったときに読み込み直す（見ている画面は変えない）。
    // 「範囲を選ぶ」は選んだ途中のものが消えるので、画面を移るまで待つ
    if (pathname === '/setup') return
    const onHidden = () => {
      if (document.visibilityState === 'hidden' && !playingRef.current) reload()
    }
    document.addEventListener('visibilitychange', onHidden)
    return () => document.removeEventListener('visibilitychange', onHidden)
  }, [readyAt, playing, pathname])

  return updated
}
