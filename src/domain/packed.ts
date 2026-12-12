// 記録ファイルの圧縮（docs/plan.md 6章63）。端末のあいだの同期で、記録をまるごと送る通信量を減らすため。
// 圧縮したファイルは { "packed": "gzip-base64", "data": "…" } の形の JSON（Gist には文字しか置けないので、gzip を base64 にする）。
// 解答は似た形の行のくり返しなので、もとの2割ほどになる（1万件で約3.1MB → 約0.6MB）

const PACKED_KIND = 'gzip-base64'
/** 圧縮したファイルは、この並びで始まる（中身をまるごと読む前に見分ける） */
const PACKED_HEAD = /^\s*\{\s*"packed"\s*:\s*"gzip-base64"/
/** base64 にするとき、一度に文字にするバイト数（大きすぎると、関数に渡せる引数の数を超える） */
const CHUNK = 0x8000

/** 圧縮したファイルか */
export function isPacked(text: string): boolean {
  return PACKED_HEAD.test(text.slice(0, 80))
}

/** この端末で圧縮・展開ができるか（iPhone は iOS 16.4 から） */
export function canPack(): boolean {
  return typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined'
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  return btoa(binary)
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** 文字を圧縮したファイルにする。圧縮できない端末では、そのまま返す（圧縮していないファイルも読めるので、困らない） */
export async function packText(text: string): Promise<string> {
  if (!canPack()) return text
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  return JSON.stringify({ packed: PACKED_KIND, data: toBase64(bytes) })
}

/** 圧縮したファイルなら、もとの文字に戻す。圧縮していないファイルは、そのまま返す。戻せなければ例外 */
export async function unpackText(text: string): Promise<string> {
  if (!isPacked(text)) return text
  if (!canPack()) throw new Error('この端末では、圧縮した記録ファイルを開けません（OS が古いためです）。')
  const raw = JSON.parse(text) as { data?: unknown }
  if (typeof raw.data !== 'string') throw new Error('圧縮した記録ファイルが壊れています。')
  const stream = new Blob([fromBase64(raw.data)]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).text()
}
