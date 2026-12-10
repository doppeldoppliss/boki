// 採点後の解説に添える「科目の分類」（資産・負債など）。docs/plan.md 6章56。純粋関数。
// 分類は勘定科目マスタ（data/accounts.json）の category をそのまま使い、問題データは変えない。
// まちがって覚えるもとにならないよう、1つの分類で言い切れない科目には付けない。
import type { AccountCategory } from './types'

const LABELS: Partial<Record<AccountCategory, string>> = {
  asset: '資産',
  'contra-asset': '資産のマイナス',
  liability: '負債',
  equity: '純資産',
  revenue: '収益',
  expense: '費用',
  // cost（工業簿記の原価の勘定・原価差異）と other（損益・本店・支店・現金過不足・保証債務など）は付けない
}

/**
 * マスタの分類では収益・費用に入っているが、そのまま「収益」「費用」と書くと誤解をまねく科目。
 * - 売上割戻・仕入割戻：売上・仕入を減らす科目（収益・費用のマイナス）
 * - 為替差損益・法人税等調整額：借方にも貸方にも出る（差損なら費用、差益なら収益のように、向きで変わる）
 * - 還付法人税等：法人税等を減らす科目
 */
const NO_LABEL = new Set(['売上割戻', '仕入割戻', '為替差損益', '法人税等調整額', '還付法人税等'])

/** 科目の分類の表示名。付けない科目は null */
export function accountKindLabel(name: string, category: AccountCategory | undefined): string | null {
  if (category === undefined || NO_LABEL.has(name)) return null
  return LABELS[category] ?? null
}

/** 仕訳に使われた科目（借方→貸方の順、重なりなし）と分類。分類を付けない科目は入れない */
export function journalAccountKinds(
  accounts: readonly string[],
  categoryOf: (name: string) => AccountCategory | undefined,
): { account: string; kind: string }[] {
  const out: { account: string; kind: string }[] = []
  const seen = new Set<string>()
  for (const account of accounts) {
    if (seen.has(account)) continue
    seen.add(account)
    const kind = accountKindLabel(account, categoryOf(account))
    if (kind !== null) out.push({ account, kind })
  }
  return out
}
