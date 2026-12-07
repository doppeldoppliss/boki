import { useEffect, useState } from 'react'

/**
 * 公開版を更新したとき、新しい版がすぐ使われるようにする。
 * サービスワーカーは新しい版を裏で受け取って入れ替わるが、開いている画面は古いままなので、
 * 入れ替わったら（controllerchange）読み込み直す。解いている途中（playing）は邪魔しないよう、
 * 解く画面を出たときまで待つ。画面に戻ってきたときにも、新しい版がないか確かめる。
 */
export function useAppUpdate(playing: boolean): void {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const sw = navigator.serviceWorker
    // 初めて開いたとき（まだサービスワーカーが働いていない）は、入れ替わっても読み込み直さない
    const hadController = sw.controller !== null
    const onChange = () => {
      if (hadController) setReady(true)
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
    if (ready && !playing) window.location.reload()
  }, [ready, playing])
}
