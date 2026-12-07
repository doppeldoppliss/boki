import { formatAmount } from '../../domain/amount'
import type { ExamSet, SetMaterial } from '../../domain/types'

/** 試算表（借方・勘定科目・貸方の3列）。8けたでも375pxに収まるよう、金額は右寄せ・等幅の数字 */
function TrialBalance({ material }: { material: Extract<SetMaterial, { kind: 'trialBalance' }> }) {
  const debitTotal = material.rows.reduce((s, r) => s + (r.debit ?? 0), 0)
  const creditTotal = material.rows.reduce((s, r) => s + (r.credit ?? 0), 0)
  return (
    <table className="w-full border-collapse text-sm">
      <caption className="mb-1 text-left font-bold">{material.title}</caption>
      <thead>
        <tr className="bg-slate-100 text-xs text-slate-600">
          <th className="w-[30%] border border-slate-300 py-1 font-normal">借方</th>
          <th className="border border-slate-300 py-1 font-normal">勘定科目</th>
          <th className="w-[30%] border border-slate-300 py-1 font-normal">貸方</th>
        </tr>
      </thead>
      <tbody>
        {material.rows.map((r) => (
          <tr key={r.account}>
            <td className="border border-slate-300 px-1.5 py-1 text-right tabular-nums">{r.debit !== undefined ? formatAmount(r.debit) : ''}</td>
            <td className="border border-slate-300 px-1.5 py-1 leading-snug">{r.account}</td>
            <td className="border border-slate-300 px-1.5 py-1 text-right tabular-nums">{r.credit !== undefined ? formatAmount(r.credit) : ''}</td>
          </tr>
        ))}
        <tr className="font-bold">
          <td className="border border-slate-300 px-1.5 py-1 text-right tabular-nums">{formatAmount(debitTotal)}</td>
          <td className="border border-slate-300 px-1.5 py-1 text-center text-xs text-slate-500">合計</td>
          <td className="border border-slate-300 px-1.5 py-1 text-right tabular-nums">{formatAmount(creditTotal)}</td>
        </tr>
      </tbody>
    </table>
  )
}

function Material({ material }: { material: SetMaterial }) {
  if (material.kind === 'trialBalance') return <TrialBalance material={material} />
  if (material.kind === 'list') {
    return (
      <div>
        <h3 className="mb-1 font-bold">{material.title}</h3>
        {/* 番号（「1.」「(1)」など）は資料の文に書く。問いの文から「資料IIIの3.」のように指せるように */}
        <ul className="space-y-2 text-sm leading-relaxed">
          {material.items.map((item, i) => (
            <li key={i} className="whitespace-pre-wrap">
              {item}
            </li>
          ))}
        </ul>
      </div>
    )
  }
  return (
    <div>
      {material.title && <h3 className="mb-1 font-bold">{material.title}</h3>}
      <p className="whitespace-pre-wrap text-sm leading-relaxed">{material.text}</p>
    </div>
  )
}

/** 大問セットの指示と資料 */
export function SetMaterials({ set }: { set: ExamSet }) {
  return (
    <div className="space-y-5">
      <p className="whitespace-pre-wrap leading-relaxed">{set.instructions}</p>
      {set.materials.map((m, i) => (
        <Material key={i} material={m} />
      ))}
    </div>
  )
}
