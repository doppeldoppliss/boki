// 金額の表示と入力の変換

/** 3桁区切りで表示する（1050000 → "1,050,000"） */
export function formatAmount(amount: number): string {
  return amount.toLocaleString('ja-JP')
}

/**
 * 小数点やマイナスの記号（. ． - − － △ ▲）が入っているか。
 * このアプリの答えはすべて0以上の整数なので、入ったら数字として読まずに知らせる（「2.5」を 25 と読まないため）
 */
export function hasNonIntegerMark(text: string): boolean {
  return /[.．−－△▲-]/.test(text)
}

/**
 * 入力された文字列から金額を読む。全角数字・カンマ・空白・「円」などは無視する。
 * 数字が1つもなければ null（未入力）。
 */
export function parseAmount(text: string): number | null {
  const digits = text
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\D/g, '')
    .slice(0, 12)
  return digits === '' ? null : Number(digits)
}
