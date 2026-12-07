// 学習記録を消えにくくする（docs/plan.md 6章35）。記録は端末の中にしかないので、ブラウザに消されると復習の予定がまるごと失われる。
// - navigator.storage.persist()：ブラウザに「容量が足りなくなっても、このサイトの保存データを消さないで」と頼む
// - ホーム画面に追加されたか：iPhone の Safari は、タブで開くだけのサイトの保存データを、しばらく開かないと消すことがある
// 画面からはこの関数だけを使う。

export interface StorageProtection {
  /** ホーム画面に追加して（アプリとして）開いているか */
  installed: boolean
  /** ブラウザが保存データを消さないと約束したか。調べられないときは null */
  persisted: boolean | null
  /** iPhone・iPad か（ホーム画面への追加のしかたの案内を分けるため） */
  ios: boolean
}

function isIos(): boolean {
  const ua = navigator.userAgent
  // iPadOS の Safari は Mac と名のるので、タッチの有無で見分ける
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
}

function isInstalled(): boolean {
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return standalone || window.matchMedia?.('(display-mode: standalone)').matches === true
}

/**
 * 保存データを消さないようブラウザに頼み、いまの状態を返す。
 * 何度呼んでもよい（もう約束されていれば頼み直さない）。persist() のないブラウザでは persisted は null。
 */
export async function protectStorage(): Promise<StorageProtection> {
  const base = { installed: isInstalled(), ios: isIos() }
  const storage = navigator.storage
  if (!storage?.persisted || !storage.persist) return { ...base, persisted: null }
  try {
    const already = await storage.persisted()
    return { ...base, persisted: already || (await storage.persist()) }
  } catch {
    return { ...base, persisted: null }
  }
}
