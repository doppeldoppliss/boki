import { describe, expect, it } from 'vitest'
import type { CardState } from '../domain/leitner'
import type { RecordSet } from '../domain/records'
import { makeAttempt, makeCard } from '../domain/testing'
import { NO_REMOVALS, SYNC_FILE, applyRemovals, buildSyncFile, createGistSync, mergeRemovals, parseSyncFile, sameRecords, syncWithGist } from './gistSync'
import type { StudyRepo } from './repo'

const TOKEN = 'test-token'
const flag = (questionId: string, flaggedAt: string) => ({ questionId, rev: 1, flaggedAt })
const empty = (): RecordSet => ({ attempts: [], cards: [], flags: [], examAttempts: [] })

/** GitHub の Gist の API のまね（gists に中身を持つ） */
function fakeGitHub() {
  const gists = new Map<string, Record<string, string>>()
  let nextId = 1
  let writes = 0
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  const view = (id: string) => ({ id, files: Object.fromEntries(Object.entries(gists.get(id) ?? {}).map(([name, content]) => [name, { content, truncated: false }])) })
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const auth = new Headers(init?.headers).get('Authorization')
    if (auth !== `Bearer ${TOKEN}`) return json({ message: 'Bad credentials' }, 401)
    const method = init?.method ?? 'GET'
    const m = url.pathname.match(/^\/gists\/(.+)$/)
    if (url.pathname === '/gists' && method === 'GET') return json([...gists.keys()].map(view))
    if (url.pathname === '/gists' && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as { files: Record<string, { content: string }> }
      const id = `g${nextId++}`
      gists.set(id, Object.fromEntries(Object.entries(body.files).map(([k, v]) => [k, v.content])))
      writes++
      return json(view(id), 201)
    }
    if (m && gists.has(m[1]!)) {
      const id = m[1]!
      if (method === 'GET') return json(view(id))
      if (method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as { files: Record<string, { content: string }> }
        gists.set(id, { ...gists.get(id), ...Object.fromEntries(Object.entries(body.files).map(([k, v]) => [k, v.content])) })
        writes++
        return json(view(id))
      }
    }
    return json({ message: 'Not Found' }, 404)
  }) as typeof fetch
  return { gists, fetch: fetchFn, writes: () => writes }
}

/** 端末の記録のまね（IndexedDB のかわり） */
function memoryRepo(initial: RecordSet = empty()): StudyRepo & { data: RecordSet } {
  const data: RecordSet = { ...initial, examAttempts: initial.examAttempts ?? [] }
  const upsert = <T>(list: T[], item: T, same: (x: T) => boolean) => [...list.filter((x) => !same(x)), item]
  return {
    data,
    async recordAnswer(attempt, card: CardState) {
      data.attempts = upsert(data.attempts, attempt, (a) => a.uid === attempt.uid)
      data.cards = upsert(data.cards, card, (c) => c.questionId === card.questionId)
    },
    getCard: async (id) => data.cards.find((c) => c.questionId === id),
    getCards: async () => data.cards,
    getAttempts: async () => data.attempts,
    getFlags: async () => data.flags,
    async setFlag(f) {
      data.flags = upsert(data.flags, f, (x) => x.questionId === f.questionId)
    },
    async removeFlag(id) {
      data.flags = data.flags.filter((f) => f.questionId !== id)
    },
    getSession: async () => null,
    saveSession: async () => undefined,
    clearSession: async () => undefined,
    getExamAttempts: async () => data.examAttempts ?? [],
    async saveExamAttempt(e) {
      data.examAttempts = upsert(data.examAttempts ?? [], e, (x) => x.uid === e.uid)
    },
    async removeExamAttempt(uid) {
      data.examAttempts = (data.examAttempts ?? []).filter((e) => e.uid !== uid)
    },
    getSettings: async () => ({ includeDraft: false }),
    saveSettings: async () => undefined,
    exportRecords: async () => ({ attempts: [...data.attempts], cards: [...data.cards], flags: [...data.flags], examAttempts: [...(data.examAttempts ?? [])] }),
    async replaceRecords(r) {
      data.attempts = [...r.attempts]
      data.cards = [...r.cards]
      data.flags = [...r.flags]
      data.examAttempts = [...(r.examAttempts ?? [])]
    },
  }
}

function memoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, v),
  }
}

const noLock = <T>(fn: () => Promise<T>) => fn()

describe('消した印', () => {
  it('消した日時より前に付けた疑義の印は取り除き、あとで付け直した印は残す', () => {
    const records = { ...empty(), flags: [flag('A', '2026-12-08T00:00:00.000Z'), flag('B', '2026-12-10T00:00:00.000Z')] }
    const removed = { flags: { A: '2026-12-09T00:00:00.000Z', B: '2026-12-09T00:00:00.000Z' }, exams: {} }
    expect(applyRemovals(records, removed).flags.map((f) => f.questionId)).toEqual(['B'])
  })

  it('2つの端末の消した印は、新しいほうの日時で合わせる', () => {
    const a = { flags: { A: '2026-12-08T00:00:00.000Z' }, exams: { x: '2026-12-08T00:00:00.000Z' } }
    const b = { flags: { A: '2026-12-09T00:00:00.000Z', B: '2026-12-07T00:00:00.000Z' }, exams: {} }
    expect(mergeRemovals(a, b)).toEqual({ flags: { A: '2026-12-09T00:00:00.000Z', B: '2026-12-07T00:00:00.000Z' }, exams: { x: '2026-12-08T00:00:00.000Z' } })
  })
})

describe('Gist のファイル', () => {
  it('書いたものを読み戻せる。空なら記録なし。壊れていれば理由を返す', () => {
    const records = { ...empty(), attempts: [makeAttempt('A', 'correct')], cards: [makeCard('A')] }
    const removed = { flags: { B: '2026-12-08T00:00:00.000Z' }, exams: {} }
    const parsed = parseSyncFile(buildSyncFile(records, removed, new Date('2026-12-09T00:00:00.000Z')))
    expect(parsed).toEqual({ records, removed })
    expect(parseSyncFile('')).toEqual({ records: empty(), removed: NO_REMOVALS })
    expect(typeof parseSyncFile('{oops')).toBe('string')
    expect(typeof parseSyncFile('{"app":"other"}')).toBe('string')
  })

  it('並び順がちがうだけなら同じ記録とみなす', () => {
    const a = makeAttempt('A', 'correct')
    const b = makeAttempt('B', 'wrong')
    expect(sameRecords({ ...empty(), attempts: [a, b] }, { ...empty(), attempts: [b, a] })).toBe(true)
    expect(sameRecords({ ...empty(), attempts: [a] }, { ...empty(), attempts: [a, b] })).toBe(false)
  })
})

describe('syncWithGist', () => {
  it('2台で解いた分が、そろえると両方に残る', async () => {
    const gh = fakeGitHub()
    gh.gists.set('g0', { [SYNC_FILE]: '' })
    const pc = memoryRepo({ ...empty(), attempts: [makeAttempt('A', 'correct')], cards: [makeCard('A')] })
    const phone = memoryRepo({ ...empty(), attempts: [makeAttempt('B', 'wrong')], cards: [makeCard('B')] })
    const sync = (base: StudyRepo) => syncWithGist({ fetch: gh.fetch, base, lock: noLock, token: TOKEN, gistId: 'g0', removed: NO_REMOVALS, now: () => new Date() })

    expect(await sync(pc)).toMatchObject({ changedLocal: false, pushed: true })
    expect(await sync(phone)).toMatchObject({ changedLocal: true, pushed: true })
    expect(await sync(pc)).toMatchObject({ changedLocal: true, pushed: false })
    expect(pc.data.attempts.map((a) => a.questionId).sort()).toEqual(['A', 'B'])
    expect(sameRecords(pc.data, phone.data)).toBe(true)
    // もう変わるものがなければ、Gist に書かない
    const writes = gh.writes()
    expect(await sync(phone)).toMatchObject({ changedLocal: false, pushed: false })
    expect(gh.writes()).toBe(writes)
  })

  it('復習箱は、あとで解いたほうの端末の状態になる', async () => {
    const gh = fakeGitHub()
    gh.gists.set('g0', { [SYNC_FILE]: '' })
    const pc = memoryRepo({ ...empty(), cards: [makeCard('A', { box: 2, lastAnsweredAt: '2026-12-08T00:00:00.000Z' })] })
    const phone = memoryRepo({ ...empty(), cards: [makeCard('A', { box: 3, lastAnsweredAt: '2026-12-09T00:00:00.000Z' })] })
    const sync = (base: StudyRepo) => syncWithGist({ fetch: gh.fetch, base, lock: noLock, token: TOKEN, gistId: 'g0', removed: NO_REMOVALS, now: () => new Date() })
    await sync(pc)
    await sync(phone)
    await sync(pc)
    expect(pc.data.cards[0]?.box).toBe(3)
  })

  it('鍵がちがえば、理由を言って止まる（端末の記録は変えない）', async () => {
    const gh = fakeGitHub()
    gh.gists.set('g0', { [SYNC_FILE]: '' })
    const pc = memoryRepo({ ...empty(), attempts: [makeAttempt('A', 'correct')] })
    await expect(syncWithGist({ fetch: gh.fetch, base: pc, lock: noLock, token: 'wrong', gistId: 'g0', removed: NO_REMOVALS, now: () => new Date() })).rejects.toThrow(/鍵/)
    expect(pc.data.attempts).toHaveLength(1)
  })
})

describe('createGistSync', () => {
  it('つなぐと同期用の Gist を作り、2台目は同じ Gist を見つける', async () => {
    const gh = fakeGitHub()
    const pcSync = createGistSync(memoryRepo({ ...empty(), attempts: [makeAttempt('A', 'correct')] }), { storage: memoryStorage(), fetch: gh.fetch, autoStart: false })
    expect(await pcSync.connect(TOKEN)).toBeNull()
    expect(gh.gists.size).toBe(1)

    const phoneBase = memoryRepo()
    const phoneSync = createGistSync(phoneBase, { storage: memoryStorage(), fetch: gh.fetch, autoStart: false })
    expect(await phoneSync.connect(` ${TOKEN}\n`)).toBeNull()
    expect(gh.gists.size).toBe(1)
    expect(phoneBase.data.attempts.map((a) => a.questionId)).toEqual(['A'])
    expect(phoneSync.status()).toMatchObject({ connected: true, syncing: false, error: null })
  })

  it('鍵がちがえば、つながずに理由を返す', async () => {
    const gh = fakeGitHub()
    const s = createGistSync(memoryRepo(), { storage: memoryStorage(), fetch: gh.fetch, autoStart: false })
    expect(await s.connect('wrong')).toMatch(/鍵/)
    expect(s.status().connected).toBe(false)
  })

  it('疑義の印を外すと、もう一方の端末でも外れる（合わせても戻ってこない）', async () => {
    const gh = fakeGitHub()
    const pcBase = memoryRepo({ ...empty(), flags: [flag('A', '2026-12-08T00:00:00.000Z')] })
    const phoneBase = memoryRepo()
    const pc = createGistSync(pcBase, { storage: memoryStorage(), fetch: gh.fetch, autoStart: false })
    const phone = createGistSync(phoneBase, { storage: memoryStorage(), fetch: gh.fetch, autoStart: false })
    await pc.connect(TOKEN)
    await phone.connect(TOKEN)
    expect(phoneBase.data.flags).toHaveLength(1)

    await phone.repo.removeFlag('A')
    await phone.syncNow()
    await pc.syncNow()
    expect(pcBase.data.flags).toHaveLength(0)
    expect(phoneBase.data.flags).toHaveLength(0)
  })

  it('同期をやめると、つないでいない状態にもどる', async () => {
    const gh = fakeGitHub()
    const s = createGistSync(memoryRepo(), { storage: memoryStorage(), fetch: gh.fetch, autoStart: false })
    await s.connect(TOKEN)
    s.disconnect()
    expect(s.status()).toEqual({ connected: false, syncing: false, lastSyncAt: null, error: null })
  })
})
