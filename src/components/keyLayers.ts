// キーを受ける「手前の層」（勘定科目を選ぶ欄・模試の確認ダイアログ）の重なり。
// 同じ種類の欄が2つ開いていても（模試の第1問で、ある問いの選ぶ欄を開いたまま次の問いの欄を開いたとき）、
// 数字キーや Esc はいちばん新しく開いた欄だけが受ける（window に付けた listener は stopPropagation では止まらないため）。

const stack: symbol[] = []

/** 層を開く（開いた順に重ねる）。閉じるときは closeLayer に返した印を渡す */
export function openLayer(): symbol {
  const token = Symbol('layer')
  stack.push(token)
  return token
}

export function closeLayer(token: symbol): void {
  const i = stack.indexOf(token)
  if (i >= 0) stack.splice(i, 1)
}

/** いちばん手前の層か */
export function isTopLayer(token: symbol): boolean {
  return stack[stack.length - 1] === token
}

/** 手前の層が1つでも開いているか（電卓の Esc は、そのあいだは受けない） */
export function anyLayerOpen(): boolean {
  return stack.length > 0
}

/** マウスで押したときにフォーカスを移さない（押したボタンにフォーカスが残って、Enter でもう一度押されないように）。キーボードの Tab では今までどおり移る */
export function keepFocus(e: { preventDefault: () => void }): void {
  e.preventDefault()
}
