import { NavLink, Outlet, ScrollRestoration, useLocation } from 'react-router'
import { useAppUpdate } from '../hooks/useAppUpdate'

const tabs = [
  { to: '/', label: 'ホーム', end: true },
  { to: '/setup', label: '出題', end: false },
  { to: '/records', label: '記録', end: false },
]

export function Layout() {
  // 問題を解いているあいだは、下のタブの代わりに「解答する」などの操作ボタンを出す
  const pathname = useLocation().pathname
  // 模試・大問まるごとを解く画面は、資料と答案を横に並べられるよう広くする
  const exam = pathname === '/exam/play'
  const playing = pathname === '/play' || exam
  useAppUpdate(playing)

  return (
    <div className={`mx-auto flex min-h-dvh flex-col ${exam ? 'max-w-6xl' : 'max-w-3xl'}`}>
      <header className="sticky top-0 z-10 bg-brand-700 px-4 pt-[env(safe-area-inset-top)] text-white">
        {/* 模試・大問まるごとを解く画面では、答案の高さを空けるため題名の帯を出さない（時計・提出の帯がその代わり） */}
        {!exam && <h1 className="py-3 text-base font-bold">簿記2級 一問一答</h1>}
      </header>

      <main className="flex-1 px-4 py-4 pb-28">
        <Outlet />
      </main>
      {/* 画面を変えたら、いちばん上から見せる（「戻る」では前の位置にもどる） */}
      <ScrollRestoration />

      {!playing && (
        <nav className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)]">
          <ul className="mx-auto flex max-w-3xl">
            {tabs.map((t) => (
              <li key={t.to} className="flex-1">
                <NavLink
                  to={t.to}
                  end={t.end}
                  className={({ isActive }) =>
                    `block py-3 text-center text-sm ${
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
