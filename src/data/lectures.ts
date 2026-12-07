// 座学に使う CPAラーニング（FINACラーニング）の講義と、アプリの論点の対応（docs/plan.md 6章29）。
// 講義の一覧：商業簿記 https://www.cpa-learning.com/courses/30003（第1〜16章）、
// 工業簿記 https://www.cpa-learning.com/courses/120005（第1〜14章。510005 も同じ章立て）。
// 1つの論点が複数の章にまたがるときは、その論点の問題を解くのに要る章をすべて書く（最後の章を見終われば解ける）。

/** 論点ID → 講義の章（画面に「講義 商1・2章」のように出す） */
export const LECTURE_OF_TOPIC: Record<string, string> = {
  basics: 'なし（3級の範囲）',
  merchandise: '商1・2章',
  'cash-bank': '商3章',
  receivables: '商4章',
  securities: '商5章',
  'fixed-assets': '商6・7章',
  lease: '商8章',
  provisions: '商9章',
  equity: '商10・13章',
  merger: '商7・10章',
  'foreign-currency': '商11章',
  'tax-effect': '商12章',
  taxes: '商12章',
  closing: '商13章',
  branch: '商14章',
  consolidation: '商15章',
  materials: '工2章',
  labor: '工3章',
  overhead: '工4・5章',
  departmental: '工6章',
  'job-order': '工7章',
  process: '工8・9章',
  standard: '工11章',
  'direct-cvp': '工12・13章',
  factory: '工14章',
}
