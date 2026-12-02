// data/ 配下の読み込み（ファイルを触るのはここと各コマンドだけ。チェックの中身は validate.ts）
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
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

  const files: LoadedFile[] = []
  for (const absolutePath of listJsonFiles(path.join(root, 'data/questions'))) {
    const relative = path.relative(root, absolutePath).split(path.sep).join('/')
    const text = readText(absolutePath)
    const data = parse(relative, text)
    if (data !== undefined) files.push({ path: relative, absolutePath, text, data })
  }
  return { accounts, topics, files, parseIssues }
}

/**
 * 前回コミット（HEAD）時点の問題ファイルを読む。
 * git が使えない・まだコミットがないときは null（比較をあきらめる）。
 */
export function loadBaseline(root: string = process.cwd()): QuestionFile[] | null {
  const git = (args: string[]): string =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
    })
  try {
    const paths = git(['ls-tree', '-r', '--name-only', 'HEAD', '--', 'data/questions'])
      .split('\n')
      .filter((p) => p.endsWith('.json'))
    const files: QuestionFile[] = []
    for (const p of paths) {
      try {
        files.push({ path: p, data: JSON.parse(git(['show', `HEAD:${p}`]).replace(/^﻿/, '')) })
      } catch {
        // 前回コミットのファイルが壊れていたら、そのファイルは比べない
      }
    }
    return files
  } catch {
    return null
  }
}

/** 今日の日付（端末の現地時間）を YYYY-MM-DD で返す */
export function localToday(now: Date = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}
