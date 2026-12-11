import { describe, expect, it } from 'vitest'
import { caretIndex, evaluateFormula, formatAmount, hasNonIntegerMark, isFormula, moveCaret, parseAmount, typeKeypadKey, typeKeypadKeyAt } from './amount'

describe('hasNonIntegerMark（小数点・マイナスの記号）', () => {
  it('小数点とマイナスの記号（半角・全角・△▲）を見つける', () => {
    for (const text of ['2.5', '２．５', '-300', '−300', '－300', '△300', '▲300']) {
      expect(hasNonIntegerMark(text)).toBe(true)
    }
  })

  it('数字・カンマ・円・空白だけなら false', () => {
    for (const text of ['1,200', '１，２００円', ' 300 ', '']) {
      expect(hasNonIntegerMark(text)).toBe(false)
    }
  })
})

describe('isFormula・evaluateFormula（答えの欄での計算）', () => {
  it('記号が入っていれば式とみなす', () => {
    for (const text of ['600*0.2', '600×0.2', '500-200', '1,200÷3', '(100+200)*2', '2.5']) expect(isFormula(text)).toBe(true)
    for (const text of ['1,200', '１２００', '']) expect(isFormula(text)).toBe(false)
  })

  it('大問の大きさ（7〜8けた）の小数の式も、誤差なしに計算する', () => {
    expect(evaluateFormula('3600000/(1-0.7)')).toEqual({ value: 12000000 })
    expect(evaluateFormula('15000000*1.1')).toEqual({ value: 16500000 })
    expect(evaluateFormula('2400000/(1-0.9)')).toEqual({ value: 24000000 })
    expect(evaluateFormula('20975000*(1-0.3)')).toEqual({ value: 14682500 })
    expect(evaluateFormula('5145000/0.35')).toEqual({ value: 14700000 })
    expect(evaluateFormula('23600/(1-0.98)')).toEqual({ value: 1180000 })
    expect(evaluateFormula('0.1+0.2-0.3')).toEqual({ value: 0 })
    expect(evaluateFormula('10/3')).toEqual({ error: '整数になりません' })
    expect(evaluateFormula('1000000/3*3')).toEqual({ value: 1000000 })
    expect(evaluateFormula('300-500')).toEqual({ value: 200, negative: true })
  })

  it('掛け算・割り算を先に、かっこの中をさらに先に計算する', () => {
    expect(evaluateFormula('600*0.2')).toEqual({ value: 120 })
    expect(evaluateFormula('100+200*3')).toEqual({ value: 700 })
    expect(evaluateFormula('(100+200)*3')).toEqual({ value: 900 })
    expect(evaluateFormula('6,000×6÷12')).toEqual({ value: 3000 })
    expect(evaluateFormula('５００−２００')).toEqual({ value: 300 })
    expect(evaluateFormula('1000*0.1*0.3')).toEqual({ value: 30 })
  })

  it('整数にならない・0で割る・読めない式は error', () => {
    expect(evaluateFormula('10/3')).toEqual({ error: '整数になりません' })
    expect(evaluateFormula('2.5')).toEqual({ error: '整数になりません' })
    expect(evaluateFormula('5/0')).toEqual({ error: '0では割れません' })
    expect(evaluateFormula('5)+1')).toEqual({ error: '式が読めません' })
    expect(evaluateFormula('5+*2')).toEqual({ error: '式が読めません' })
  })

  it('マイナスになる式は、符号を外した数に negative を付ける', () => {
    expect(evaluateFormula('9000-9320')).toEqual({ value: 320, negative: true })
    expect(evaluateFormula('-300')).toEqual({ value: 300, negative: true })
    expect(evaluateFormula('(100-400)*2')).toEqual({ value: 600, negative: true })
    expect(evaluateFormula('300-300')).toEqual({ value: 0 })
  })

  it('打ちかけの式は、そこまでで計算した暫定の値に partial を付ける', () => {
    expect(evaluateFormula('4000+')).toEqual({ value: 4000, partial: true })
    expect(evaluateFormula('600×')).toEqual({ value: 600, partial: true })
    expect(evaluateFormula('6,000÷')).toEqual({ value: 6000, partial: true })
    expect(evaluateFormula('600*0.')).toEqual({ value: 0, partial: true })
    expect(evaluateFormula('(100+200')).toEqual({ value: 300, partial: true })
    expect(evaluateFormula('(100+200)*(3')).toEqual({ value: 900, partial: true })
    expect(evaluateFormula('(100+200)*(')).toEqual({ value: 300, partial: true })
    expect(evaluateFormula('100-300*')).toEqual({ value: 200, negative: true, partial: true })
    expect(evaluateFormula('600*0.2')).toEqual({ value: 120 })
  })

  it('暫定の値も出せない打ちかけの式は incomplete を付ける', () => {
    for (const text of ['(', '-', '((', '10/3+']) {
      expect(evaluateFormula(text)).toEqual({ error: '式が途中です', incomplete: true })
    }
  })
})

describe('typeKeypadKey（スマホの金額の欄のキー）', () => {
  it('数字・00・小数点・かっこは後ろに足す', () => {
    expect(typeKeypadKey('', '6')).toBe('6')
    expect(typeKeypadKey('6', '00')).toBe('600')
    expect(typeKeypadKey('600×0', '.')).toBe('600×0.')
    expect(typeKeypadKey('', '(')).toBe('(')
    expect(typeKeypadKey('(100＋200', ')')).toBe('(100＋200)')
  })
  it('3桁区切りで表示している数にも続けて打てる（カンマは読むときに外れる）', () => {
    expect(parseAmount(typeKeypadKey('1,200', '5'))).toBe(12005)
    expect(evaluateFormula(typeKeypadKey(typeKeypadKey('1,200', '×'), '3'))).toEqual({ value: 3600 })
  })
  it('⌫ は最後の1文字を消す', () => {
    expect(typeKeypadKey('600×', 'BS')).toBe('600')
    expect(parseAmount(typeKeypadKey('1,200', 'BS'))).toBe(120)
    expect(typeKeypadKey('', 'BS')).toBe('')
  })
  it('演算を続けて押すと、前の演算と入れかえる', () => {
    expect(typeKeypadKey('600＋', '×')).toBe('600×')
    expect(typeKeypadKey('600×', '−')).toBe('600−')
  })
  it('空の欄では ＋×÷ を受けず、− は受ける', () => {
    expect(typeKeypadKey('', '＋')).toBe('')
    expect(typeKeypadKey('', '×')).toBe('')
    expect(typeKeypadKey('', '÷')).toBe('')
    expect(typeKeypadKey('', '−')).toBe('−')
  })
  it('キーで打った式は、欄と同じく計算できる', () => {
    const keys = ['6', '00', '0', '×', '6', '÷', '1', '2'] as const
    const text = keys.reduce<string>((t, k) => typeKeypadKey(t, k), '')
    expect(text).toBe('6000×6÷12')
    expect(evaluateFormula(text)).toEqual({ value: 3000 })
  })
})

describe('スマホのキーのカーソル（docs/plan.md 6章62）', () => {
  /** カーソルを | で見せる */
  const show = (text: string, tail: number): string => {
    const at = caretIndex(text, tail)
    return text.slice(0, at) + '|' + text.slice(at)
  }

  it('位置は「カーソルより右の文字の数」。カンマは数えず、端で止まる', () => {
    expect(show('3600÷2', 0)).toBe('3600÷2|')
    expect(show('3600÷2', 2)).toBe('3600|÷2')
    expect(show('3,600', 3)).toBe('3,|600')
    expect(show('3,600', 4)).toBe('|3,600')
    expect(moveCaret('3,600', 0, 1)).toBe(1)
    expect(moveCaret('3,600', 4, 1)).toBe(4)
    expect(moveCaret('3,600', 0, -1)).toBe(0)
    expect(moveCaret('3,600', 2, -5)).toBe(0)
    // 文字が減って、覚えていた位置が文字数を超えたら、いちばん左にする
    expect(show('12', 5)).toBe('|12')
    expect(show('', 3)).toBe('|')
  })

  it('カーソルの位置に打つ。打ったあとも、カーソルの右の文字の数は変わらない', () => {
    // 「3600÷(1−0.7)」の 3600 を 36000 に直す：÷ の左へ動かして 0 を打つ
    const text = '3600÷(1−0.7)'
    const tail = moveCaret(text, 0, 8)
    expect(show(text, tail)).toBe('3600|÷(1−0.7)')
    const typed = typeKeypadKeyAt(text, tail, '0')
    expect(show(typed, tail)).toBe('36000|÷(1−0.7)')
    expect(evaluateFormula(typed)).toEqual({ value: 120000 })
  })

  it('⌫ はカーソルの左の1文字を消す。いちばん左では何も消さない', () => {
    expect(typeKeypadKeyAt('1600−600', 4, 'BS')).toBe('160−600')
    expect(typeKeypadKeyAt('1600−600', 3, 'BS')).toBe('1600600')
    expect(typeKeypadKeyAt('1600−600', 8, 'BS')).toBe('1600−600')
  })

  it('3桁区切りの数の途中でも打てる・消せる（読み直してカンマが付けかわっても、カーソルは同じ数字の左）', () => {
    // 「3,|600」で 5 を打つ → 35,600。カーソルは 600 の左のまま
    const typed = formatAmount(parseAmount(typeKeypadKeyAt('3,600', 3, '5')) ?? 0)
    expect(typed).toBe('35,600')
    expect(show(typed, 3)).toBe('35,|600')
    // 「12,|345」で ⌫ → カンマを飛ばして 2 を消す → 1,345
    const erased = formatAmount(parseAmount(typeKeypadKeyAt('12,345', 3, 'BS')) ?? 0)
    expect(erased).toBe('1,345')
    expect(show(erased, 3)).toBe('1,|345')
  })

  it('演算のすぐ右で演算を押すと入れかえる。左に何もない所では ＋×÷ を受けない', () => {
    expect(typeKeypadKeyAt('600＋200', 3, '×')).toBe('600×200')
    expect(typeKeypadKeyAt('600', 3, '×')).toBe('600')
    expect(typeKeypadKeyAt('600', 3, '−')).toBe('−600')
    expect(typeKeypadKeyAt('600200', 3, '＋')).toBe('600＋200')
  })

  it('カーソルがいちばん右なら、これまでのキーと同じ', () => {
    for (const text of ['', '6', '1,200', '600×', '(100＋200']) {
      for (const key of ['7', '00', '.', '＋', '−', '×', '÷', '(', ')', 'BS'] as const) {
        expect(typeKeypadKeyAt(text, 0, key)).toBe(typeKeypadKey(text, key))
      }
    }
  })
})
