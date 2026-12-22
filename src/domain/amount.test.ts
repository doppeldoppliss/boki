import { describe, expect, it } from 'vitest'
import { caretIndex, evaluateFormula, formatAmount, hasNonIntegerMark, isFormula, moveCaret, parseAmount, readDigits, readTyped, typeKeypadKey, typeKeypadKeyAt, typeKeypadKeyOnReentry, typeOnReentry } from './amount'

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

describe('数字の途中を直す（docs/plan.md 6章70）', () => {
  /** カーソルを | で見せる */
  const show = (text: string, tail: number): string => {
    const at = caretIndex(text, tail)
    return text.slice(0, at) + '|' + text.slice(at)
  }
  /** 画面と同じ流れで読む：式ならそのまま、数字なら読み直して3桁区切り（直している途中の先頭の0は残す） */
  const settle = (text: string, tail: number): string => {
    if (isFormula(text)) return text
    const { value, draft } = readDigits(text, tail)
    return draft ?? (value === null ? '' : formatAmount(value))
  }

  it('readDigits：カーソルが右端でないときは、先頭の0を落とさずに残す', () => {
    expect(readDigits('000', 3)).toEqual({ value: 0, draft: '000' })
    expect(readDigits('0,500', 4)).toEqual({ value: 500, draft: '0,500' })
    expect(readDigits('0005', 1)).toEqual({ value: 5, draft: '0,005' })
    expect(readDigits('00500', 5)).toEqual({ value: 500, draft: '00,500' })
    // 先頭が0でなければ、ふつうに読む
    expect(readDigits('5,000', 3)).toEqual({ value: 5000, draft: null })
    expect(readDigits('0', 1)).toEqual({ value: 0, draft: null })
    expect(readDigits('', 2)).toEqual({ value: null, draft: null })
  })

  it('readDigits：右端で打っているときは、これまでどおり先頭の0を落とす', () => {
    expect(readDigits('05', 0)).toEqual({ value: 5, draft: null })
    expect(readDigits('00', 0)).toEqual({ value: 0, draft: null })
    expect(readDigits('000', 0)).toEqual({ value: 0, draft: null })
  })

  it('スマホのキー：1,000 の 1 を消して 5 を打つと 5,000（うしろの0が消えない）', () => {
    let text = '1,000'
    const tail = 3
    expect(show(text, tail)).toBe('1,|000')
    text = settle(typeKeypadKeyAt(text, tail, 'BS'), tail)
    expect(show(text, tail)).toBe('|000')
    text = settle(typeKeypadKeyAt(text, tail, '5'), tail)
    expect(show(text, tail)).toBe('5,|000')
  })

  it('スマホのキー：10,500 の 1 を消して 2・3 と打つと 230,500（打った順に、消した所へ入る）', () => {
    let text = '10,500'
    const tail = 4
    expect(show(text, tail)).toBe('1|0,500')
    text = settle(typeKeypadKeyAt(text, tail, 'BS'), tail)
    expect(show(text, tail)).toBe('|0,500')
    text = settle(typeKeypadKeyAt(text, tail, '2'), tail)
    expect(show(text, tail)).toBe('2|0,500')
    text = settle(typeKeypadKeyAt(text, tail, '3'), tail)
    expect(show(text, tail)).toBe('23|0,500')
  })

  it('スマホのキー：1,005 の 1 を消して 7 を打つと 7,005', () => {
    let text = settle(typeKeypadKeyAt('1,005', 3, 'BS'), 3)
    expect(show(text, 3)).toBe('|005')
    text = settle(typeKeypadKeyAt(text, 3, '7'), 3)
    expect(show(text, 3)).toBe('7,|005')
  })

  /** PCの欄：prev の caret の位置で1文字打つ・消す（ブラウザがやること）→ readTyped → 読み直し */
  const pc = (prev: string, caret: number, action: string): string => {
    const deleting = action === 'BS' ? 'backward' : action === 'DEL' ? 'forward' : null
    const next =
      action === 'BS' ? prev.slice(0, caret - 1) + prev.slice(caret) : action === 'DEL' ? prev.slice(0, caret) + prev.slice(caret + 1) : prev.slice(0, caret) + action + prev.slice(caret)
    const at = action === 'BS' ? caret - 1 : action === 'DEL' ? caret : caret + action.length
    const typed = readTyped(prev, next, at, deleting)
    return show(settle(typed.text, typed.tail), typed.tail)
  }
  const at = (shown: string): [string, number] => [shown.replace('|', ''), shown.indexOf('|')]

  it('PC：数字の途中を直しても、カーソルは同じ数字の左に残る', () => {
    // 1,250,000 の 2 を消して 3 を打つ → 1,350,000（前は 1,500,003）
    const erased = pc(...at('1,2|50,000'), 'BS')
    expect(erased).toBe('1|50,000')
    expect(pc(...at(erased), '3')).toBe('1,3|50,000')
    // 123,456 の 1 の右で 9・8 と打つ → 19,823,456（前は 19,234,568）
    const nine = pc(...at('1|23,456'), '9')
    expect(nine).toBe('1,9|23,456')
    expect(pc(...at(nine), '8')).toBe('19,8|23,456')
  })

  it('PC：カンマのすぐ右の Backspace は、カンマの左の数字を消す。すぐ左の Delete は、カンマの右の数字を消す', () => {
    expect(pc(...at('1,|250,000'), 'BS')).toBe('|250,000')
    expect(pc(...at('12,|345'), 'BS')).toBe('1,|345')
    expect(pc(...at('1|,250,000'), 'DEL')).toBe('1|50,000')
    // 数字を消したときは、そのまま
    expect(pc(...at('1,25|0,000'), 'BS')).toBe('12|0,000')
    expect(pc(...at('1,2|50,000'), 'DEL')).toBe('12|0,000')
  })

  it('PC：先頭の数字を消しても、うしろの0が残る。右端で打つときは、これまでどおり', () => {
    const erased = pc(...at('1|,000'), 'BS')
    expect(erased).toBe('|000')
    expect(pc(...at(erased), '5')).toBe('5,|000')
    expect(pc(...at('0|'), '5')).toBe('5|')
    expect(pc(...at('1,234|'), '5')).toBe('12,345|')
    expect(pc(...at('1,234|'), 'BS')).toBe('123|')
  })

  it('PC：読むときに落ちる文字（円・空白など）は、カーソルの位置に数えない', () => {
    expect(readTyped('', '1,234円', 2, null)).toEqual({ text: '1,234円', tail: 3 })
    expect(readTyped('1,234', '1,2a34', 4, null)).toEqual({ text: '1,2a34', tail: 2 })
    // 式は、カンマ以外の文字を数える
    expect(readTyped('600*', '600*2', 5, null)).toEqual({ text: '600*2', tail: 0 })
    expect(readTyped('600*2', '6000*2', 4, null)).toEqual({ text: '6000*2', tail: 2 })
  })
})

describe('入り直した欄は、最初の1打で前の値と置きかわる（docs/plan.md 6章84）', () => {
  it('スマホのキー：数字・00・小数点・開きかっこは、前の値を消してから打つ', () => {
    expect(typeKeypadKeyOnReentry('8,000', '5')).toBe('5')
    expect(typeKeypadKeyOnReentry('8,000', '00')).toBe('00')
    expect(typeKeypadKeyOnReentry('8,000', '.')).toBe('.')
    expect(typeKeypadKeyOnReentry('8,000', '(')).toBe('(')
    // 置きかえたあとは、ふつうの打ち方に戻る
    expect(typeKeypadKey(typeKeypadKeyOnReentry('8,000', '5'), '0')).toBe('50')
  })

  it('スマホのキー：演算と閉じかっこは前の値に続け、⌫ は右端の1文字だけ消す', () => {
    expect(typeKeypadKeyOnReentry('8,000', '＋')).toBe('8,000＋')
    expect(typeKeypadKeyOnReentry('8,000', '−')).toBe('8,000−')
    expect(typeKeypadKeyOnReentry('8,000', '×')).toBe('8,000×')
    expect(typeKeypadKeyOnReentry('8,000', '÷')).toBe('8,000÷')
    expect(typeKeypadKeyOnReentry('8,000', ')')).toBe('8,000)')
    expect(typeKeypadKeyOnReentry('8,000', 'BS')).toBe('8,00')
    expect(readDigits(typeKeypadKeyOnReentry('8,000', 'BS'), 0).value).toBe(800)
    // 続けた式は、そのまま計算できる
    expect(evaluateFormula(typeKeypadKey(typeKeypadKeyOnReentry('8,000', '＋'), '5'))).toEqual({ value: 8005 })
  })

  it('PC：演算の記号を1つだけ打ったときは前の値に続け、ほかは打った文字に置きかわる', () => {
    expect(typeOnReentry('8,000', '+')).toBe('8,000+')
    expect(typeOnReentry('8,000', '＋')).toBe('8,000＋')
    expect(typeOnReentry('8,000', '*')).toBe('8,000*')
    expect(typeOnReentry('8,000', '×')).toBe('8,000×')
    expect(typeOnReentry('8,000', '/')).toBe('8,000/')
    expect(typeOnReentry('8,000', '-')).toBe('8,000-')
    expect(isFormula(typeOnReentry('8,000', '+'))).toBe(true)
    expect(evaluateFormula(`${typeOnReentry('8,000', '-')}500`)).toEqual({ value: 7500 })
    expect(typeOnReentry('8,000', '5')).toBe('5')
    expect(typeOnReentry('8,000', '５')).toBe('５')
    expect(typeOnReentry('8,000', '')).toBe('')
    // 貼りつけた数・式は、そのまま置きかわる
    expect(typeOnReentry('8,000', '1,200')).toBe('1,200')
    expect(typeOnReentry('8,000', '600*2')).toBe('600*2')
    expect(typeOnReentry('8,000', '(')).toBe('(')
  })

  it('PC：前の値がないときは、続けない', () => {
    expect(typeOnReentry('', '+')).toBe('+')
  })
})

describe('日本語入力のまま打った記号（docs/plan.md 6章90）', () => {
  it('「ー」はマイナス、「・」は割り算、「。」は小数点として読む（捨てて別の数にしない）', () => {
    expect(isFormula('8000ー200')).toBe(true)
    expect(evaluateFormula('8000ー200')).toEqual({ value: 7800 })
    expect(evaluateFormula('6000・5')).toEqual({ value: 1200 })
    expect(evaluateFormula('200＊2。5')).toEqual({ value: 500 })
  })
})
