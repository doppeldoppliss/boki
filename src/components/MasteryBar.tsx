import type { Mastery } from '../domain/stats'

const PARTS: { key: keyof Mastery; label: string; color: string }[] = [
  { key: 'mastered', label: '習得', color: 'bg-emerald-500' },
  { key: 'settling', label: '定着しかけ', color: 'bg-sky-500' },
  { key: 'shaky', label: '不安定', color: 'bg-amber-400' },
  { key: 'unseen', label: '未着手', color: 'bg-slate-200' },
]

/** 論点の定着度を、細い帯の割合で見せる（左から 習得・定着しかけ・不安定・未着手） */
export function MasteryBar({ mastery, className = '' }: { mastery: Mastery; className?: string }) {
  const total = mastery.unseen + mastery.shaky + mastery.settling + mastery.mastered
  if (total === 0) return null
  const label = PARTS.filter((p) => mastery[p.key] > 0)
    .map((p) => `${p.label} ${mastery[p.key]}問`)
    .join('・')
  return (
    <span className={`flex h-1.5 overflow-hidden rounded bg-slate-200 ${className}`} role="img" aria-label={`定着度：${label}`}>
      {PARTS.map((p) =>
        mastery[p.key] > 0 ? <span key={p.key} className={`block h-full ${p.color}`} style={{ width: `${(mastery[p.key] / total) * 100}%` }} /> : null,
      )}
    </span>
  )
}

/** 帯の色の見かた（1行） */
export function MasteryLegend() {
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
      {PARTS.map((p) => (
        <span key={p.key} className="inline-flex items-center gap-1">
          <span className={`inline-block h-2 w-2 rounded-sm ${p.color}`} aria-hidden="true" />
          {p.label}
        </span>
      ))}
    </span>
  )
}
