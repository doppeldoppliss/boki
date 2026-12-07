import { describe, expect, it } from 'vitest'
import { anyLayerOpen, closeLayer, isTopLayer, openLayer } from './keyLayers'

describe('keyLayers（キーを受ける手前の層）', () => {
  it('いちばん新しく開いた層だけが手前。閉じると前の層が手前にもどる', () => {
    expect(anyLayerOpen()).toBe(false)
    const first = openLayer()
    const second = openLayer()
    expect(isTopLayer(second)).toBe(true)
    expect(isTopLayer(first)).toBe(false)
    closeLayer(second)
    expect(isTopLayer(first)).toBe(true)
    // 先に開いたほうを先に閉じても、残りが手前になる
    const third = openLayer()
    closeLayer(first)
    expect(isTopLayer(third)).toBe(true)
    closeLayer(third)
    closeLayer(third)
    expect(anyLayerOpen()).toBe(false)
  })
})
