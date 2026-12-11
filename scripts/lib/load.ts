// data/ 配下の読み込み（ファイルを触るのはここと各コマンドだけ。チェックの中身は validate.ts）
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { Issue, QuestionFile } from './validate'

export interface LoadedFile extends QuestionFile {
  /** ディスク上の絶対パス */
  absolutePath: string
  /** ファイルの中身（改行はLFにそろえてある） */
  text: string
}

export interface LoadedData {
  accounts: unknown
  topics: unknown
  files: LoadedFile[]
  /** 大問セット（data/sets/**） */
  sets: LoadedFile[]
  /** 模試（data/mocks/*） */
  mocks: LoadedFile[]
  /** 姉妹問題の組（data/sisters.json。まだなければ空の配列） */
  sisters: unknown
  /** JSONとして読めなかったファイル */
  parseIssues: Issue[]
}

function listJsonFiles(dir: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) found.push(...listJsonFiles(full))
    else if (entry.name.endsWith('.json')) found.push(full)
  }
  return found.sort()
}

function readText(file: string): string {
  return readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n')
}

export function loadData(root: string = process.cwd()): LoadedData {
  const parseIssues: Issue[] = []
  const parse = (relative: string, text: string): unknown => {
    try {
      return JSON.parse(text)
    } catch (e) {
      parseIssues.push({
        level: 'error',
        file: relative,
        message: `JSONとして読めない：${e instanceof Error ? e.message : String(e)}`,
      })
      return undefined
    }
  }

  const accounts = parse('data/accounts.json', readText(path.join(root, 'data/accounts.json')))
  const topics = parse('data/topics.json', readText(path.join(root, 'data/topics.json')))
  const sistersPath = path.join(root, 'data/sisters.json')
  const sisters = existsSync(sistersPath) ? parse('data/sisters.json', readText(sistersPath)) : []

  const readDir = (dir: string): LoadedFile[] => {
    const loaded: LoadedFile[] = []
    const full = path.join(root, dir)
    if (!existsSync(full)) return loaded
    for (const absolutePath of listJsonFiles(full)) {
      const relative = path.relative(root, absolutePath).split(path.sep).join('/')
      const text = readText(absolutePath)
      const data = parse(relative, text)
      if (data !== undefined) loaded.push({ path: relative, absolutePath, text, data })
    }
    return loaded
  }
  const files = readDir('data/questions')
  const sets = readDir('data/sets')
  const mocks = readDir('data/mocks')
  return { accounts, topics, files, sets, mocks, sisters, parseIssues }
}

const GIT_BUFFER = 256 * 1024 * 1024

/**
 * 比べる相手のコミットを決める。
 * ふだんは HEAD（＝まだコミットしていない変更を、前回コミットと比べる）。
 * 公開のときは HEAD と作業フォルダが同じで何も見つからないので、環境変数 VALIDATE_BASE に push 前のコミットを渡す。
 * 渡されたコミットが読めないとき（はじめての push、履歴が浅い）は HEAD に戻す。git が使えなければ null。
 */
export function resolveBaselineRef(requested: string | undefined, root: string = process.cwd()): string | null {
  const exists = (ref: string): boolean => {
    try {
      execFileSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd: root, stdio: 'ignore' })
      return true
    } catch {
      return false
    }
  }
  // 「-」で始まるものは git のオプションと取りちがえるので使わない。0だけの値は「前のコミットなし」の印
  if (requested && /^[0-9A-Za-z][0-9A-Za-z._/~^-]*$/.test(requested) && !/^0+$/.test(requested) && exists(requested)) {
    return requested
  }
  return exists('HEAD') ? 'HEAD' : null
}

/**
 * `git cat-file --batch` の出力を、頼んだ順の中身の並びにする（なかったものは undefined）。
 * 1つ分は「<名前> <種類> <バイト数>\n<中身>\n」、ないものは「<名前> missing\n」。
 */
export function parseCatFileBatch(output: Buffer, count: number): (string | undefined)[] {
  const result: (string | undefined)[] = []
  let pos = 0
  for (let i = 0; i < count; i++) {
    const lineEnd = output.indexOf(0x0a, pos)
    if (lineEnd < 0) {
      result.push(undefined)
      continue
    }
    const header = output.toString('utf8', pos, lineEnd)
    pos = lineEnd + 1
    const size = /^\S+ \S+ (\d+)$/.exec(header)
    if (!size) {
      // missing など。中身は付かない
      result.push(undefined)
      continue
    }
    const length = Number(size[1])
    result.push(output.toString('utf8', pos, pos + length))
    pos += length + 1
  }
  return result
}

/** あるコミットのファイルを、git を1回呼ぶだけでまとめて読む（ファイルごとに呼ぶと、validate の時間の半分以上がここになる） */
function readBlobs(root: string, ref: string, paths: readonly string[]): (string | undefined)[] {
  if (paths.length === 0) return []
  const output = execFileSync('git', ['cat-file', '--batch'], {
    cwd: root,
    input: paths.map((p) => `${ref}:${p}\n`).join(''),
    stdio: ['pipe', 'pipe', 'ignore'],
    maxBuffer: GIT_BUFFER,
  })
  return parseCatFileBatch(output, paths.length)
}

/**
 * 比べる相手のコミット（ふだんは HEAD）時点の問題ファイルを読む。
 * git が使えない・まだコミットがないときは null（比較をあきらめる）。
 */
export function loadBaseline(root: string = process.cwd(), dir = 'data/questions', ref = 'HEAD'): QuestionFile[] | null {
  try {
    const paths = execFileSync('git', ['ls-tree', '-r', '--name-only', ref, '--', dir], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: GIT_BUFFER,
    })
      .split('\n')
      .filter((p) => p.endsWith('.json'))
    const texts = readBlobs(root, ref, paths)
    const files: QuestionFile[] = []
    paths.forEach((p, i) => {
      const text = texts[i]
      if (text === undefined) return
      try {
        files.push({ path: p, data: JSON.parse(text.replace(/^\uFEFF/, '')) })
      } catch {
        // そのコミットのファイルが壊れていたら、そのファイルは比べない
      }
    })
    return files
  } catch {
    return null
  }
}

/** 比べる相手のコミット（ふだんは HEAD）時点の1つのファイルを JSON として読む。git が使えない・ファイルがないときは undefined */
export function loadBaselineJson(relative: string, root: string = process.cwd(), ref = 'HEAD'): unknown {
  try {
    const [text] = readBlobs(root, ref, [relative])
    return text === undefined ? undefined : JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    return undefined
  }
}

/** 今日の日付（端末の現地時間）を YYYY-MM-DD で返す */
export function localToday(now: Date = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}
