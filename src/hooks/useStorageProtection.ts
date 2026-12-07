// 学習記録を消えにくくする頼み（persist）と、ホーム画面に追加されたかを、アプリを開いて1回だけ調べる。
import { useEffect, useState } from 'react'
import { protectStorage } from '../storage/protection'
import type { StorageProtection } from '../storage/protection'

let pending: Promise<StorageProtection> | null = null

/** 起動時に呼ぶ（画面を開く前から頼んでおく）。何度呼んでも1回だけ頼む */
export function startStorageProtection(): Promise<StorageProtection> {
  pending ??= protectStorage()
  return pending
}

/** 調べ終わるまでは null */
export function useStorageProtection(): StorageProtection | null {
  const [status, setStatus] = useState<StorageProtection | null>(null)
  useEffect(() => {
    let cancelled = false
    void startStorageProtection().then((s) => {
      if (!cancelled) setStatus(s)
    })
    return () => {
      cancelled = true
    }
  }, [])
  return status
}
