import { Link, NavLink, Outlet, ScrollRestoration, useLocation } from 'react-router'
import { useAppUpdate } from '../hooks/useAppUpdate'
import { AmountKeypad } from './AmountKeypad'

// 2つ目はホームのボタンと同じ名前にする（同じ画面を別の名前で呼ばない）
const tabs = [
  { to: '/', label: 'ホーム', end: true },
  { to: '/setup', label: '範囲を選ぶ', end: false },
  { to: '/exam', label: '大問・模試', end: false },
  { to: '/records', label: '記録', end: false },
]

export function Layout() {
  // 問題を解いているあいだは、下のタブの代わりに「解答する」などの操作ボタンを出す
  const pathname = useLocation().pathname
  // 模試・大問まるごとを解く画面は、資料と答案を横に並べられるよう広くする
  const exam = pathname === '/exam/play'
  const play = pathname === '/play'
  const playing = play || exam
  const updated = useAppUpdate(playing, pathname)

  return (
    <div className={`mx-auto flex min-h-dvh flex-col ${exam ? 'max-w-6xl' : 'max-w-3xl'}`}>
      {/* ダークモードでは、色の入れかえで明るくならないよう、暗い緑の帯のままにする */}
      <header className="sticky top-0 z-10 bg-brand-700 px-4 pt-[env(safe-area-inset-top)] text-white dark:bg-[#042f2e] dark:text-[#ccfbf1]">
        {/* 模試・大問まるごとを解く画面では、答案の高さを空けるため題名の帯を出さない（時計・提出の帯がその代わり） */}
        {/* 題名を押すと、どの画面からでもすぐホームへ（問題を解いている途中でも確かめない。解いた分は1問ごとに保存済み） */}
        {/* 一問一答を解く画面も、スマホ（幅768px未満）では題名の帯を出さない（2026-12-12。docs/plan.md 6章69②）。金額のキーを出すと、
            問題文と欄に使えるのが画面の半分を切っていたので、48pxを問題文に回す。ホームへは、何問目の帯の「ホーム」から */}
        {!exam && (
          <h1 className={`text-base font-bold ${play ? 'hidden md:block' : ''}`}>
            <Link to="/" className="inline-block py-3 pr-4">
              簿記2級 一問一答
            </Link>
          </h1>
        )}
      </header>

      <main className="flex-1 px-4 py-4 pb-28">
        <Outlet />
        <AmountKeypad />
      </main>
      {/* 画面を変えたら、いちばん上から見せる（「戻る」では前の位置にもどる） */}
      <ScrollRestoration />

      {updated && (
        <p
          role="status"
          className="fixed inset-x-4 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 mx-auto max-w-sm rounded-lg bg-slate-800 px-3 py-2 text-center text-sm text-white shadow-lg"
        >
          アプリを新しい版にしました
        </p>
      )}

      {!playing && (
        <nav className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)]">
          <ul className="mx-auto flex max-w-3xl">
            {tabs.map((t) => (
              <li key={t.to} className="flex-1">
                <NavLink
                  to={t.to}
                  end={t.end}
                  className={({ isActive }) =>
                    `block py-3 text-center text-sm whitespace-nowrap ${
                      isActive ? 'font-bold text-brand-700' : 'text-slate-500'
                    }`
                  }
                >
                  {t.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  )
}
