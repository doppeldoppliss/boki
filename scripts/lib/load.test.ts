import { describe, expect, it } from 'vitest'
import { parseCatFileBatch } from './load'

/** `git cat-file --batch` が返す1つ分 */
function blob(name: string, content: string): Buffer {
  const body = Buffer.from(content, 'utf8')
  return Buffer.concat([Buffer.from(`${name} blob ${body.length}\n`), body, Buffer.from('\n')])
}

describe('parseCatFileBatch', () => {
  it('頼んだ順に中身を返す（日本語・改行をふくむ中身も、バイト数どおりに切る）', () => {
    const a = '[{"id":"C-A-001","text":"備品を売却した。\\n代金は現金"}]\n'
    const b = '{"x":1}'
    const out = Buffer.concat([blob('1111', a), blob('2222', b)])
    expect(parseCatFileBatch(out, 2)).toEqual([a, b])
  })

  it('ないファイルは undefined にして、あとのファイルはずれない', () => {
    const out = Buffer.concat([blob('1111', 'A'), Buffer.from('HEAD:data/none.json missing\n'), blob('3333', 'C')])
    expect(parseCatFileBatch(out, 3)).toEqual(['A', undefined, 'C'])
  })

  it('空のファイルと、出力が足りないとき', () => {
    expect(parseCatFileBatch(blob('1111', ''), 2)).toEqual(['', undefined])
  })
})
