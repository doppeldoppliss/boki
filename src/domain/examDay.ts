// 受験の日付（docs/plan.md 1章）。1日の目安（pace.ts）と、直前の総ざらい（leitner.ts）が使う。
// pace.ts からも同じ名前で取り出せる（画面は pace.ts から読む）

/** 目標の期限：2027年3月中の合格（ネット試験は3月4日〜31日。4月からは出題区分表が変わる） */
export const GOAL_DAY = '2027-03-31'
/**
 * 1回目の受験日。3月8日〜13日に予約する（docs/plan.md 1章）。予約するまでは、その幅の最後の日を仮に置く。
 * 予約したら、その日に書きかえて EXAM_DAY_TENTATIVE を false にする
 */
export const EXAM_DAY = '2027-03-13'
/** EXAM_DAY がまだ仮の日（予約前）か */
export const EXAM_DAY_TENTATIVE = true
