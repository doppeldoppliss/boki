import { topics } from '../data'

// 雛形：分野・論点の選択、出題数、2027改定ラベルの除外は手順③で実装する
export function SetupScreen() {
  const fields = [
    { id: 'commercial', name: '商業簿記' },
    { id: 'industrial', name: '工業簿記' },
  ] as const

  return (
    <div className="space-y-4">
      {fields.map((f) => (
        <section key={f.id} className="rounded-xl bg-white p-4 shadow-sm">
          <h2 className="mb-2 font-bold">{f.name}</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {topics
              .filter((t) => t.field === f.id)
              .map((t) => (
                <li key={t.id} className="flex justify-between py-2">
                  <span>{t.name}</span>
                  <span className="text-slate-400">第{t.examSections.join('・')}問</span>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
