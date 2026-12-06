import { describe, expect, it } from 'vitest'
import { precacheEntries, precacheProblems } from './precache'

const list = (entries: string) => `define(["./workbox-x"],function(e){e.precacheAndRoute([${entries}],{})})`
const OK =
  '{url:"index.html",revision:"aaa"},{url:"assets/index-abc.js",revision:null},{url:"assets/index-def.css",revision:null},{url:"manifest.webmanifest",revision:"m1"}'

describe('precacheEntries', () => {
  it('ファイル名と版を取り出す', () => {
    expect(precacheEntries(list(OK))).toEqual([
      { url: 'index.html', revision: 'aaa' },
      { url: 'assets/index-abc.js', revision: null },
      { url: 'assets/index-def.css', revision: null },
      { url: 'manifest.webmanifest', revision: 'm1' },
    ])
  })
})

describe('precacheProblems', () => {
  it('正しい一覧なら問題なし', () => {
    expect(precacheProblems(list(OK))).toEqual([])
  })
  it('同じファイルが同じ版で2回あるのは問題にしない', () => {
    expect(precacheProblems(list(`${OK},{url:"manifest.webmanifest",revision:"m1"}`))).toEqual([])
  })
  it('同じファイルが版ちがいで2回あると問題にする', () => {
    expect(precacheProblems(list(`${OK},{url:"manifest.webmanifest",revision:"m2"}`))).toEqual([
      'manifest.webmanifest が版ちがいで 2 回登録されている',
    ])
  })
  it('アプリ本体や index.html がないと問題にする', () => {
    expect(precacheProblems(list('{url:"favicon.ico",revision:"f"}'))).toEqual([
      'index.html が一覧にない',
      'アプリ本体（assets/*.js）が一覧にない',
      'スタイル（assets/*.css）が一覧にない',
    ])
    expect(precacheProblems('self.skipWaiting()')[0]).toBe('保存するファイルの一覧が見つからない')
  })
})
