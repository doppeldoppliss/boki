import { useState } from 'react'
import { useStorageProtection } from '../hooks/useStorageProtection'
import { loadUiPref, saveUiPref } from '../storage/uiPrefs'

/**
 * ホーム画面への追加の案内（1行）。学習記録は端末の中にしかなく、iPhone の Safari のタブで開くだけだと
 * しばらく開かないあいだに消されることがあるため。ホーム画面から開いているとき・ブラウザが保存を約束したときは出さない。
 */
export function InstallHint() {
  const status = useStorageProtection()
  const [closed, setClosed] = useState(() => loadUiPref('installHintClosed'))
  if (!status || closed || status.installed) return null
  if (!status.ios && status.persisted !== false) return null

  const close = () => {
    saveUiPref('installHintClosed', true)
    setClosed(true)
  }
  return (
    <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900" role="note">
      <p className="min-w-0 flex-1 leading-relaxed">
        {status.ios ? (
          <>ホーム画面に追加して開くと、学習記録が消えにくくなります（Safari の共有ボタン →「ホーム画面に追加」）。</>
        ) : (
          <>アプリとして追加して開くと、学習記録が消えにくくなります（ブラウザのメニュー →「ホーム画面に追加」か「インストール」）。</>
        )}
      </p>
      <button type="button" onClick={close} className="-my-1 h-10 shrink-0 rounded-lg px-2 text-sm font-bold text-amber-900" aria-label="ホーム画面への追加の案内を閉じる">
        閉じる
      </button>
    </div>
  )
}
