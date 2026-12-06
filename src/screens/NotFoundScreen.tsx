import { Link } from 'react-router'

/** どの画面にも当てはまらないアドレスを開いたとき */
export function NotFoundScreen() {
  return (
    <div className="rounded-xl bg-white p-4 text-slate-600 shadow-sm">
      この画面はありません。アドレスがまちがっているか、古いリンクです。
      <Link to="/" className="mt-3 block rounded-lg bg-brand-700 py-3 text-center font-bold text-white">
        ホームへ
      </Link>
    </div>
  )
}
