// 記録の画面の「端末のあいだの同期」の欄（Gist 同期。★ 本公開で外す。docs/plan.md 6章50）
import { useEffect, useState } from 'react'
import { gistSync } from '../storage'

const TOKEN_PAGE = 'https://github.com/settings/personal-access-tokens/new'

function timeText(iso: string): string {
  const d = new Date(iso)
  return `${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function GistSyncPanel() {
  const [status, setStatus] = useState(() => gistSync.status())
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  useEffect(() => gistSync.subscribe(() => setStatus(gistSync.status())), [])

  const connect = async () => {
    setBusy(true)
    setMessage(null)
    const error = await gistSync.connect(token)
    setBusy(false)
    if (error) setMessage(error)
    else {
      setToken('')
      setMessage('つなぎました。これからは、開いたとき・閉じるとき・解いているあいだは10分ごとに、自動でそろえます。')
    }
  }

  return (
    <section className="rounded-xl bg-white p-4 shadow-sm">
      <h2 className="font-bold">端末のあいだの同期（仮）</h2>
      <p className="mt-1 text-sm text-slate-500">
        iPhone と PC の記録を、GitHub の秘密の Gist を通して自動でそろえます（本公開のときに外す、仮の仕組みです）。
      </p>

      {status.connected ? (
        <>
          <p className="mt-3 text-sm" role="status">
            {status.syncing ? 'そろえています…' : status.lastSyncAt ? `${timeText(status.lastSyncAt)} にそろえました。` : 'まだそろえていません。'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            開いたとき・閉じるとき・解いているあいだは10分ごとにそろえます（通信量を抑えるため）。別の端末で解いた分をすぐ見たいときは「今すぐそろえる」を押してください。
          </p>
          {status.error && (
            <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">
              {status.error}
            </p>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={status.syncing}
              onClick={() => void gistSync.syncNow()}
              className="h-12 rounded-lg border border-brand-700 font-bold text-brand-700 disabled:opacity-50"
            >
              今すぐそろえる
            </button>
            <button
              type="button"
              onClick={() => {
                gistSync.disconnect()
                setMessage('この端末の同期をやめました（この端末の記録と Gist の記録は、どちらも残っています）。')
              }}
              className="h-12 rounded-lg border border-slate-300 text-sm text-slate-600"
            >
              この端末の同期をやめる
            </button>
          </div>
        </>
      ) : (
        <>
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
            <li>
              PC で{' '}
              <a href={TOKEN_PAGE} target="_blank" rel="noreferrer" className="font-bold text-brand-700 underline">
                GitHub の鍵（トークン）を作る画面
              </a>{' '}
              を開く。
            </li>
            <li>名前は何でもよい。期限は2027年4月末ごろまで。「Permissions」の「Account」で「Gists」だけを「Read and write」にして作る。</li>
            <li>表示された鍵（github_pat_ で始まる文字）をコピーして、下に貼り「つなぐ」を押す。</li>
            <li>もう1台（iPhone）でも、同じ鍵を貼って「つなぐ」を押す。鍵を送るのに使ったメモは消しておく。</li>
          </ol>
          <div className="mt-3 flex gap-2">
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="鍵を貼る"
              aria-label="GitHub の鍵（トークン）"
              className="h-12 min-w-0 flex-1 rounded-lg border border-slate-300 px-3 text-sm"
            />
            <button
              type="button"
              disabled={busy || token.trim() === ''}
              onClick={() => void connect()}
              className="h-12 shrink-0 rounded-lg bg-brand-700 px-5 font-bold text-white disabled:bg-slate-300"
            >
              {busy ? 'つないでいます…' : 'つなぐ'}
            </button>
          </div>
          <p className="mt-2 text-xs text-slate-500">鍵はこの端末の中だけに保存します。GitHub の画面からいつでも無効にできます。</p>
        </>
      )}
      {message && (
        <p className="mt-3 rounded bg-slate-50 p-2 text-sm" role="status">
          {message}
        </p>
      )}
    </section>
  )
}
