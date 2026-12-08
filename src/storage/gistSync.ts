// 端末のあいだで学習記録をそろえる（GitHub の秘密の Gist を置き場所にする）。
// ★ 本人が iPhone と PC で使うための仮の仕組み。本公開のときは外す（docs/plan.md 6章50 に外し方）。
//
// しくみ：Gist の記録ファイルを取ってくる → この端末の記録と合わせる（mergeRecords。どちらの記録も消さない）
// → 合わせた結果をこの端末に書き戻し、Gist にも戻す。合わせ方は「記録の読み込み」と同じなので、
// 2台が同時に書いても、次にそろえたときに両方の解答が残る。
// 消したもの（疑義の印・途中でやめた模試の記録）は、合わせると戻ってきてしまうので、「消した印」を一緒に置く。
// Gist のファイルは書き出しファイルと同じ形（＋消した印）なので、手で落として「記録の読み込み」にも使える
import { buildExport, mergeRecords, parseExport } from '../domain/records'
import type { RecordSet } from '../domain/records'
import type { StudyRepo } from './repo'

/** Gist の中の記録ファイルの名前（この名前のファイルを持つ Gist を探す） */
export const SYNC_FILE = 'boki2-sync.json'
const GIST_DESCRIPTION = '簿記2級 一問一答の学習記録（端末のあいだの同期用）'
const API = 'https://api.github.com'
const CONFIG_KEY = 'boki2-gist-sync'
const REMOVED_KEY = 'boki2-gist-sync-removed'
/** 記録を書いてから、そろえるまで待つ時間（続けて解いているあいだは、まとめて1回にする） */
const PUSH_DELAY_MS = 4000
/** 画面に戻ったとき、前回からこれだけたっていれば、そろえ直す */
const RESYNC_AFTER_MS = 30_000

/** 消した印。キーは疑義の印なら問題ID、模試・大問の記録なら uid。値は消した日時（ISO） */
export interface Removals {
  flags: Record<string, string>
  exams: Record<string, string>
}

export const NO_REMOVALS: Removals = { flags: {}, exams: {} }

function later(a: string | undefined, b: string): string {
  return a !== undefined && a > b ? a : b
}

/** 消した印を合わせる（同じものは新しいほうの日時） */
export function mergeRemovals(a: Removals, b: Removals): Removals {
  const flags = { ...a.flags }
  for (const [k, v] of Object.entries(b.flags)) flags[k] = later(flags[k], v)
  const exams = { ...a.exams }
  for (const [k, v] of Object.entries(b.exams)) exams[k] = later(exams[k], v)
  return { flags, exams }
}

/** 消した印より前の記録を取り除く（消したあとで付け直した疑義の印・保存し直した記録は残す） */
export function applyRemovals(records: RecordSet, removed: Removals): RecordSet {
  return {
    ...records,
    flags: records.flags.filter((f) => !(removed.flags[f.questionId] !== undefined && removed.flags[f.questionId]! >= f.flaggedAt)),
    examAttempts: (records.examAttempts ?? []).filter((e) => !(removed.exams[e.uid] !== undefined && removed.exams[e.uid]! >= e.updatedAt)),
  }
}

/** 並び順にかかわらず、同じ記録か */
export function sameRecords(a: RecordSet, b: RecordSet): boolean {
  const key = (r: RecordSet) =>
    JSON.stringify([
      [...r.attempts].sort((x, y) => x.uid.localeCompare(y.uid)),
      [...r.cards].sort((x, y) => x.questionId.localeCompare(y.questionId)),
      [...r.flags].sort((x, y) => x.questionId.localeCompare(y.questionId)),
      [...(r.examAttempts ?? [])].sort((x, y) => x.uid.localeCompare(y.uid)),
    ])
  return key(a) === key(b)
}

function sameRemovals(a: Removals, b: Removals): boolean {
  const key = (r: Removals) => JSON.stringify([Object.entries(r.flags).sort(), Object.entries(r.exams).sort()])
  return key(a) === key(b)
}

function isRemovalMap(v: unknown): v is Record<string, string> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).every((x) => typeof x === 'string')
}

/** Gist に置くファイルの中身（書き出しファイルと同じ形＋消した印） */
export function buildSyncFile(records: RecordSet, removed: Removals, now: Date): string {
  return JSON.stringify({ ...buildExport(records, now), removed })
}

/** Gist のファイルを読む。空なら記録なし。読めなければ理由の文字列 */
export function parseSyncFile(text: string): { records: RecordSet; removed: Removals } | string {
  if (text.trim() === '') return { records: { attempts: [], cards: [], flags: [], examAttempts: [] }, removed: NO_REMOVALS }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return 'Gist の記録ファイルが壊れています。'
  }
  const parsed = parseExport(raw)
  if (typeof parsed === 'string') return parsed
  const r = (raw as { removed?: unknown }).removed as { flags?: unknown; exams?: unknown } | undefined
  const removed: Removals = {
    flags: isRemovalMap(r?.flags) ? r.flags : {},
    exams: isRemovalMap(r?.exams) ? r.exams : {},
  }
  const { attempts, cards, flags, examAttempts } = parsed
  return { records: { attempts, cards, flags, examAttempts: examAttempts ?? [] }, removed }
}

// ---- GitHub の API ----

type Fetch = typeof fetch

export class SyncError extends Error {}

function headers(token: string): HeadersInit {
  return { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
}

async function call(fetchFn: Fetch, token: string, path: string, init: RequestInit = {}): Promise<unknown> {
  let res: Response
  try {
    res = await fetchFn(`${API}${path}`, { ...init, headers: { ...headers(token), ...(init.body ? { 'Content-Type': 'application/json' } : {}) } })
  } catch {
    throw new SyncError('通信できませんでした（電波のない所では、つながったときにそろえます）。')
  }
  if (res.status === 401) throw new SyncError('鍵（トークン）が正しくないか、期限が切れています。新しい鍵を作って貼り直してください。')
  if (res.status === 403 || res.status === 429) throw new SyncError('GitHub に断られました（鍵に Gist の権限がないか、短い時間に使いすぎました）。')
  if (res.status === 404) throw new SyncError('同期用の Gist が見つかりません（消されたかもしれません）。この端末の同期をやめて、つなぎ直してください。')
  if (!res.ok) throw new SyncError(`GitHub の返事がおかしいです（${res.status}）。少し待ってからそろえ直してください。`)
  return res.json()
}

interface GistFile {
  content?: string
  truncated?: boolean
  raw_url?: string
}
interface Gist {
  id: string
  files: Record<string, GistFile | null>
}

/** Gist の記録ファイルの中身を取ってくる（大きいときは raw_url から） */
async function readGist(fetchFn: Fetch, token: string, gistId: string): Promise<string> {
  const gist = (await call(fetchFn, token, `/gists/${gistId}`)) as Gist
  const file = gist.files[SYNC_FILE]
  if (!file) return ''
  if (!file.truncated) return file.content ?? ''
  if (!file.raw_url) throw new SyncError('Gist の記録ファイルを読めませんでした。')
  try {
    const res = await fetchFn(file.raw_url)
    if (!res.ok) throw new Error()
    return await res.text()
  } catch {
    throw new SyncError('Gist の記録ファイルを読めませんでした。')
  }
}

async function writeGist(fetchFn: Fetch, token: string, gistId: string, content: string): Promise<void> {
  await call(fetchFn, token, `/gists/${gistId}`, { method: 'PATCH', body: JSON.stringify({ files: { [SYNC_FILE]: { content } } }) })
}

/** 鍵の持ち主の Gist から、同期用のものを探す。なければ秘密の Gist を作る */
export async function findOrCreateGist(fetchFn: Fetch, token: string, initialContent: string): Promise<{ gistId: string; created: boolean }> {
  for (let page = 1; page <= 10; page++) {
    const list = (await call(fetchFn, token, `/gists?per_page=100&page=${page}`)) as Gist[]
    const found = list.find((g) => g.files[SYNC_FILE] !== undefined)
    if (found) return { gistId: found.id, created: false }
    if (list.length < 100) break
  }
  const created = (await call(fetchFn, token, '/gists', {
    method: 'POST',
    body: JSON.stringify({ description: GIST_DESCRIPTION, public: false, files: { [SYNC_FILE]: { content: initialContent } } }),
  })) as Gist
  return { gistId: created.id, created: true }
}

/**
 * 1回そろえる。Gist を読み、この端末の記録と合わせて書き戻し、Gist にも戻す（変わったときだけ）。
 * lock の中では、端末の記録を読んでから書き戻すまでのあいだに、ほかの書き込みが入らない。
 */
export async function syncWithGist(deps: {
  fetch: Fetch
  base: Pick<StudyRepo, 'exportRecords' | 'replaceRecords'>
  lock: <T>(fn: () => Promise<T>) => Promise<T>
  token: string
  gistId: string
  removed: Removals
  now: () => Date
}): Promise<{ changedLocal: boolean; pushed: boolean; removed: Removals }> {
  const remote = parseSyncFile(await readGist(deps.fetch, deps.token, deps.gistId))
  if (typeof remote === 'string') throw new SyncError(remote)
  const removed = mergeRemovals(deps.removed, remote.removed)
  const { merged, changedLocal } = await deps.lock(async () => {
    const local = await deps.base.exportRecords()
    const merged = applyRemovals(mergeRecords(local, remote.records), removed)
    const changedLocal = !sameRecords(merged, local)
    if (changedLocal) await deps.base.replaceRecords(merged)
    return { merged, changedLocal }
  })
  const pushed = !sameRecords(merged, remote.records) || !sameRemovals(removed, remote.removed)
  if (pushed) await writeGist(deps.fetch, deps.token, deps.gistId, buildSyncFile(merged, removed, deps.now()))
  return { changedLocal, pushed, removed }
}

// ---- 端末での動き（設定の保存・自動でそろえる・画面への知らせ） ----

interface SyncConfig {
  token: string
  gistId: string
  lastSyncAt?: string
}

export interface SyncStatus {
  /** この端末で同期をつないでいるか */
  connected: boolean
  syncing: boolean
  lastSyncAt: string | null
  error: string | null
}

/** 同期でこの端末の記録が変わったときに出す知らせ（記録を読み直す画面が受ける） */
export const SYNCED_EVENT = 'boki2-gist-synced'

export interface GistSync {
  /** 画面が使う保存口（書き込みのたびに、少し待ってからそろえる） */
  repo: StudyRepo
  status(): SyncStatus
  subscribe(listener: () => void): () => void
  connect(token: string): Promise<string | null>
  disconnect(): void
  syncNow(): Promise<void>
}

export function createGistSync(base: StudyRepo, env: { storage: Storage | null; fetch: Fetch; autoStart: boolean }): GistSync {
  const { storage } = env
  const read = <T>(key: string): T | null => {
    try {
      const raw = storage?.getItem(key)
      return raw ? (JSON.parse(raw) as T) : null
    } catch {
      return null
    }
  }
  const write = (key: string, value: unknown) => {
    try {
      if (value === null) storage?.removeItem(key)
      else storage?.setItem(key, JSON.stringify(value))
    } catch {
      // 保存できなくても、記録そのものには関わらない
    }
  }

  let config = read<SyncConfig>(CONFIG_KEY)
  let syncing = false
  let again = false
  let error: string | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  const listeners = new Set<() => void>()
  const notify = () => listeners.forEach((l) => l())

  // 端末の記録を読んでから書き戻すまで、ほかの書き込みを待たせる
  let chain: Promise<unknown> = Promise.resolve()
  const lock = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn, fn)
    chain = run.catch(() => undefined)
    return run
  }

  const removals = () => read<Removals>(REMOVED_KEY) ?? NO_REMOVALS
  const noteRemoved = (kind: keyof Removals, id: string) => {
    const r = removals()
    write(REMOVED_KEY, { ...r, [kind]: { ...r[kind], [id]: new Date().toISOString() } })
  }

  const syncNow = async (): Promise<void> => {
    if (!config) return
    if (syncing) {
      again = true
      return
    }
    syncing = true
    error = null
    notify()
    try {
      const result = await syncWithGist({ fetch: env.fetch, base, lock, token: config.token, gistId: config.gistId, removed: removals(), now: () => new Date() })
      write(REMOVED_KEY, result.removed)
      config = { ...config, lastSyncAt: new Date().toISOString() }
      write(CONFIG_KEY, config)
      if (result.changedLocal && typeof window !== 'undefined') window.dispatchEvent(new Event(SYNCED_EVENT))
    } catch (e) {
      error = e instanceof SyncError ? e.message : 'そろえられませんでした。'
    } finally {
      syncing = false
      notify()
    }
    if (again) {
      again = false
      await syncNow()
    }
  }

  const schedule = () => {
    if (!config) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      void syncNow()
    }, PUSH_DELAY_MS)
  }

  /** 書き込みは lock の中で行い、終わったら少し待ってそろえる */
  const written = <A extends unknown[]>(fn: (...args: A) => Promise<void>) => async (...args: A) => {
    await lock(() => fn(...args))
    schedule()
  }

  const repo: StudyRepo = {
    ...base,
    recordAnswer: written(base.recordAnswer),
    setFlag: written(base.setFlag),
    removeFlag: written(async (questionId: string) => {
      noteRemoved('flags', questionId)
      await base.removeFlag(questionId)
    }),
    saveExamAttempt: written(base.saveExamAttempt),
    removeExamAttempt: written(async (uid: string) => {
      noteRemoved('exams', uid)
      await base.removeExamAttempt(uid)
    }),
    replaceRecords: written(base.replaceRecords),
  }

  if (env.autoStart && typeof window !== 'undefined') {
    // 開いたとき・画面に戻ったとき・電波が戻ったときにそろえる
    setTimeout(() => void syncNow(), 1000)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && timer) {
        // 裏に回る前に、待っていた分をすぐ送る
        clearTimeout(timer)
        timer = null
        void syncNow()
      } else if (document.visibilityState === 'visible') {
        const last = config?.lastSyncAt ? Date.parse(config.lastSyncAt) : 0
        if (Date.now() - last > RESYNC_AFTER_MS) void syncNow()
      }
    })
    window.addEventListener('online', () => void syncNow())
  }

  return {
    repo,
    status: () => ({ connected: config !== null, syncing, lastSyncAt: config?.lastSyncAt ?? null, error }),
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async connect(token) {
      const trimmed = token.trim()
      if (trimmed === '') return '鍵（トークン）を貼ってください。'
      try {
        const local = await base.exportRecords()
        const { gistId } = await findOrCreateGist(env.fetch, trimmed, buildSyncFile(local, removals(), new Date()))
        config = { token: trimmed, gistId }
        write(CONFIG_KEY, config)
        error = null
        notify()
        await syncNow()
        return error
      } catch (e) {
        return e instanceof SyncError ? e.message : 'つなげませんでした。'
      }
    },
    disconnect() {
      config = null
      error = null
      write(CONFIG_KEY, null)
      if (timer) clearTimeout(timer)
      timer = null
      notify()
    },
    syncNow,
  }
}
