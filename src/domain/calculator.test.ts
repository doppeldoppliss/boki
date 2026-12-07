import { describe, expect, it } from 'vitest'
import { type CalcKey, type CalcState, displayOf, initialCalc, pressKey, takesEnter } from './calculator'

/** "12+3=" のように打った結果の表示。× は *、÷ は /、⌫ は < で書く */
function run(keys: string, from: CalcState = initialCalc): string {
  return displayOf(press(keys, from))
}
function press(keys: string, from: CalcState = initialCalc): CalcState {
  let s = from
  for (const k of keys.match(/00|<|./g) ?? []) s = pressKey(s, (k === '<' ? 'BS' : k) as CalcKey)
  return s
}

describe('電卓（押した順に計算する）', () => {
  it('はじめは 0', () => {
    expect(displayOf(initialCalc)).toBe('0')
  })

  it('四則演算と3けた区切り', () => {
    expect(run('1200+300=')).toBe('1,500')
    expect(run('5000-1200=')).toBe('3,800')
    expect(run('600*12=')).toBe('7,200')
    expect(run('3600/4=')).toBe('900')
  })

  it('実物の電卓と同じく、押した順に計算する（2＋3×4＝20）', () => {
    expect(run('2+3*4=')).toBe('20')
  })

  it('演算キーを押すと、それまでの結果が出る', () => {
    expect(run('2+3*')).toBe('5')
  })

  it('小数も誤差なく計算する', () => {
    expect(run('0.1+0.2=')).toBe('0.3')
    expect(run('7300*0.1*50/365=')).toBe('100')
  })

  it('割り切れないときは12けたに収まるように四捨五入する', () => {
    expect(run('10/3=')).toBe('3.33333333333')
    expect(run('2/3=')).toBe('0.66666666667') // 先頭の0も1けたに数える
  })

  it('マイナスの結果も出せる', () => {
    expect(run('3200-3300=')).toBe('−100')
  })

  it('＝のあとに数字を打つと新しい計算、演算キーなら続きの計算', () => {
    const done = press('100+50=')
    expect(run('2*3=', done)).toBe('6')
    expect(run('*2=', done)).toBe('300')
  })

  it('演算キーを続けて押したら、あとのキーに置きかわる', () => {
    expect(run('8+-3=')).toBe('5')
  })

  it('00 と 小数点', () => {
    expect(run('12')).toBe('12')
    expect(run('1200')).toBe('1,200')
    expect(run('00')).toBe('0')
    expect(run('.5')).toBe('0.5')
    expect(run('1..5')).toBe('1.5')
  })

  it('⌫ で1けた消し、C ですべて消す', () => {
    expect(run('123<')).toBe('12')
    expect(run('1+2C')).toBe('0')
  })

  it('入力は12けたまで', () => {
    expect(run('1234567890123')).toBe('123,456,789,012')
  })

  it('0で割ったときと、けたがあふれたときは E。C 以外は受けつけない', () => {
    expect(run('5/0=')).toBe('E')
    expect(run('5/0=3+')).toBe('E')
    expect(run('5/0=C7')).toBe('7')
    expect(run('999999999999*10=')).toBe('E')
  })
})

describe('takesEnter（Enter を「＝」として受けるか）', () => {
  const run = (keys: CalcKey[]) => keys.reduce((s, k) => pressKey(s, k), initialCalc)
  it('演算を押して「＝」の前なら受け、計算し終えたあと・数字だけのときは画面にゆずる', () => {
    expect(takesEnter(initialCalc)).toBe(false)
    expect(takesEnter(run(['5', '0']))).toBe(false)
    expect(takesEnter(run(['5', '0', '*']))).toBe(true)
    expect(takesEnter(run(['5', '0', '*', '1', '0', '0']))).toBe(true)
    expect(takesEnter(run(['5', '0', '*', '1', '0', '0', '=']))).toBe(false)
    expect(takesEnter(run(['5', '/', '0', '=']))).toBe(false)
  })
})
