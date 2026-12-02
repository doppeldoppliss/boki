import { Link } from 'react-router'
import { allQuestions, topics } from '../data'

// 雛形：今日の復習数・分野別正答率は手順④（記録と復習）で実装する
export function HomeScreen() {
  const verified = allQuestions.filter((q) => q.status === 'verified').length
  const draft = allQuestions.filter((q) => q.status === 'draft').length

  return (
    <div className="space-y-4">
      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="text-sm text-slate-500">今日の復習</h2>
        <p className="mt-1 text-3xl font-bold">
          0<span className="ml-1 text-base font-normal">問</span>
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Link
            to="/play"
            className="rounded-lg bg-brand-700 py-3 text-center font-bold text-white"
          >
            今日の復習
          </Link>
          <Link
            to="/setup"
            className="rounded-lg border border-brand-700 py-3 text-center font-bold text-brand-700"
          >
            問題を選ぶ
          </Link>
        </div>
      </section>

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="text-sm text-slate-500">収録問題</h2>
        <p className="mt-1">
          出題可能 <b>{verified}</b> 問 ／ 検証待ち <b>{draft}</b> 問 ／ 論点 {topics.length}
        </p>
      </section>
    </div>
  )
}
