import { describe, expect, it, vi } from 'vitest'
import type { CardState } from '../domain/leitner'
import type { ExamAttempt, RecordSet } from '../domain/records'
import { isPacked, unpackText } from '../domain/packed'
import { makeAttempt, makeCard } from '../domain/testing'
import { NO_REMOVALS, SYNC_FILE, SYNC_PACK_FROM, applyRemovals, buildSyncFile, createGistSync, mergeRemovals, packsAt, parseSyncFile, sameRecords, syncWithGist } from './gistSync'
import type { StudyRepo } from './repo'

const TOKEN = 'test-token'
const flag = (questionId: string, flaggedAt: string) => ({ questionId, rev: 1, flaggedAt })
const empty = (): RecordSet => ({ attempts: [], cards: [], flags: [], examAttempts: [] })

const RAW_HOST = 'https://gist.githubusercontent.com'

/** GitHub の Gist の API のまね（gists に中身を持つ）。truncateOver より長いファイルは、本物と同じく頭だけを返して raw_url を付ける */
function fakeGitHub(truncateOver = Infinity) {
  const gists = new Map<string, Record<string, string>>()
  const versions = new Map<string, number>()
  let nextId = 1
  let writes = 0
  let reads = 0
  let rawReads = 0
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  const bump = (id: string) => versions.set(id, (versions.get(id) ?? 0) + 1)
  const view = (id: string) => ({
    id,
    files: Object.fromEntries(
      Object.entries(gists.get(id) ?? {}).map(([name, content]) => [
        name,
        content.length > truncateOver ? { content: content.slice(0, truncateOver), truncated: true, raw_url: `${RAW_HOST}/raw/${id}/${name}` } : { content, truncated: false },
      ]),
    ),
    history: [{ version: `v${versions.get(id) ?? 0}` }],
  })
  /** ほかの端末が送ったことにする */
  const set = (id: string, files: Record<string, string>) => {
    gists.set(id, files)
    bump(id)
  }
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    // 大きいファイルの中身（鍵なしで読める）
    const raw = url.origin === RAW_HOST ? url.pathname.match(/^\/raw\/([^/]+)\/(.+)$/) : null
    if (raw) {
      rawReads++
      const content = gists.get(raw[1]!)?.[raw[2]!]
      return content === undefined ? new Response('', { status: 404 }) : new Response(content)
    }
    const auth = new Headers(init?.headers).get('Authorization')
    if (auth !== `Bearer ${TOKEN}`) return json({ message: 'Bad credentials' }, 401)
    const method = init?.method ?? 'GET'
    const commits = url.pathname.match(/^\/gists\/([^/]+)\/commits$/)
    if (commits && gists.has(commits[1]!)) return json([{ version: `v${versions.get(commits[1]!) ?? 0}` }])
    const m = url.pathname.match(/^\/gists\/([^/]+)$/)
    if (url.pathname === '/gists' && method === 'GET') return json([...gists.keys()].map(view))
    if (url.pathname === '/gists' && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as { files: Record<string, { content: string }> }
      const id = `g${nextId++}`
      set(id, Object.fromEntries(Object.entries(body.files).map(([k, v]) => [k, v.content])))
      writes++
      return json(view(id), 201)
    }
    if (m && gists.has(m[1]!)) {
      const id = m[1]!
      if (method === 'GET') {
        reads++
        return json(view(id))
      }
      if (method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as { files: Record<string, { content: string }> }
        set(id, { ...gists.get(id), ...Object.fromEntries(Object.entries(body.files).map(([k, v]) => [k, v.content])) })
        writes++
        return json(view(id))
      }
    }
    return json({ message: 'Not Found' }, 404)
  }) as typeof fetch
  return { gists, set, fetch: fetchFn, writes: () => writes, reads: () => reads, rawReads: () => rawReads }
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
    atomically: (fn) => fn(),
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

/** Gist に置かれた記録を読む（圧縮していても、していなくても。テストを走らせる日で、送る形が変わるため） */
async function stored(gh: ReturnType<typeof fakeGitHub>, id: string): Promise<RecordSet> {
  const parsed = parseSyncFile(await unpackText(gh.gists.get(id)![SYNC_FILE]!))
  if (typeof parsed === 'string') throw new Error(parsed)
  return parsed.records
}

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

  it('前にそろえたときから Gist が変わっていなければ、読まない（記録が増えていれば送るだけ）', async () => {
    const gh = fakeGitHub()
    gh.set('g0', { [SYNC_FILE]: '' })
    const pc = memoryRepo({ ...empty(), attempts: [makeAttempt('A', 'correct')], cards: [makeCard('A')] })
    const base = { fetch: gh.fetch, base: pc, lock: noLock, token: TOKEN, gistId: 'g0', removed: NO_REMOVALS, now: () => new Date() }
    const first = await syncWithGist(base)
    expect(first).toMatchObject({ read: true, pushed: true, known: { attempts: 1 } })

    // 何も書いていなければ、読みも送りもしない
    const reads = gh.reads()
    const writes = gh.writes()
    expect(await syncWithGist({ ...base, known: first.known, dirty: false })).toMatchObject({ read: false, pushed: false })
    expect([gh.reads(), gh.writes()]).toEqual([reads, writes])

    // 書いていれば、読まずに送る
    await pc.recordAnswer(makeAttempt('B', 'wrong'), makeCard('B'))
    const second = await syncWithGist({ ...base, known: first.known, dirty: true })
    expect(second).toMatchObject({ read: false, pushed: true, known: { attempts: 2 } })
    expect(gh.reads()).toBe(reads)
    expect((await stored(gh, 'g0')).attempts.map((a) => a.questionId).sort()).toEqual(['A', 'B'])
  })

  it('ほかの端末が送っていれば（版が変わっていれば）、読んで合わせる', async () => {
    const gh = fakeGitHub()
    gh.set('g0', { [SYNC_FILE]: '' })
    const a = makeAttempt('A', 'correct')
    const pc = memoryRepo({ ...empty(), attempts: [a] })
    const base = { fetch: gh.fetch, base: pc, lock: noLock, token: TOKEN, gistId: 'g0', removed: NO_REMOVALS, now: () => new Date() }
    const first = await syncWithGist(base)
    gh.set('g0', { [SYNC_FILE]: buildSyncFile({ ...empty(), attempts: [a, makeAttempt('B', 'wrong')] }, NO_REMOVALS, new Date()) })
    const second = await syncWithGist({ ...base, known: first.known, dirty: false })
    expect(second).toMatchObject({ read: true, changedLocal: true })
    expect(pc.data.attempts.map((a) => a.questionId).sort()).toEqual(['A', 'B'])
  })

  it('この端末の解答が前の Gist より少なければ、版が同じでも読んで合わせる（Gist の記録を減らさない）', async () => {
    const gh = fakeGitHub()
    gh.set('g0', { [SYNC_FILE]: '' })
    const pc = memoryRepo({ ...empty(), attempts: [makeAttempt('A', 'correct'), makeAttempt('B', 'wrong')] })
    const base = { fetch: gh.fetch, base: pc, lock: noLock, token: TOKEN, gistId: 'g0', removed: NO_REMOVALS, now: () => new Date() }
    const first = await syncWithGist(base)
    pc.data.attempts = [makeAttempt('C', 'correct')]
    const second = await syncWithGist({ ...base, known: first.known, dirty: true })
    expect(second.read).toBe(true)
    expect(pc.data.attempts).toHaveLength(3)
  })

  it('圧縮して送る端末と、圧縮せずに送る端末がまじっても、両方に残る（docs/plan.md 6章63）', async () => {
    const gh = fakeGitHub()
    gh.gists.set('g0', { [SYNC_FILE]: '' })
    const pc = memoryRepo({ ...empty(), attempts: [makeAttempt('A', 'correct')], cards: [makeCard('A')] })
    const phone = memoryRepo({ ...empty(), attempts: [makeAttempt('B', 'wrong')], cards: [makeCard('B')] })
    const sync = (base: StudyRepo, pack: boolean) =>
      syncWithGist({ fetch: gh.fetch, base, lock: noLock, token: TOKEN, gistId: 'g0', removed: NO_REMOVALS, now: () => new Date(), pack })

    // PC は圧縮して送る
    expect(await sync(pc, true)).toMatchObject({ pushed: true })
    expect(isPacked(gh.gists.get('g0')![SYNC_FILE]!)).toBe(true)
    // スマホは圧縮したファイルを読んで合わせ、圧縮せずに送る
    expect(await sync(phone, false)).toMatchObject({ changedLocal: true, pushed: true })
    expect(isPacked(gh.gists.get('g0')![SYNC_FILE]!)).toBe(false)
    expect(await sync(pc, true)).toMatchObject({ changedLocal: true, pushed: false })
    expect(pc.data.attempts.map((a) => a.questionId).sort()).toEqual(['A', 'B'])
    expect(sameRecords(pc.data, phone.data)).toBe(true)
  })

  it('送る記録は、決めた日（学習日）から圧縮する。その前は圧縮しない（docs/plan.md 6章64）', async () => {
    expect(SYNC_PACK_FROM).toBe('2026-12-14')
    // 学習日は午前4時に変わる（端末の現地時間）
    expect(packsAt(new Date(2026, 11, 14, 3, 59))).toBe(false)
    expect(packsAt(new Date(2026, 11, 14, 4, 0))).toBe(true)

    const gh = fakeGitHub()
    gh.gists.set('g0', { [SYNC_FILE]: '' })
    const pc = memoryRepo({ ...empty(), attempts: [makeAttempt('A', 'correct')], cards: [makeCard('A')] })
    const sync = (now: Date) => syncWithGist({ fetch: gh.fetch, base: pc, lock: noLock, token: TOKEN, gistId: 'g0', removed: NO_REMOVALS, now: () => now })
    await sync(new Date(2026, 11, 13, 12))
    expect(isPacked(gh.gists.get('g0')![SYNC_FILE]!)).toBe(false)
    await pc.recordAnswer(makeAttempt('B', 'wrong'), makeCard('B'))
    await sync(new Date(2026, 11, 14, 12))
    expect(isPacked(gh.gists.get('g0')![SYNC_FILE]!)).toBe(true)
    expect((await stored(gh, 'g0')).attempts).toHaveLength(2)
  })

  it('壊れた圧縮ファイルは、理由を言って止まる（端末の記録も Gist も変えない）', async () => {
    const gh = fakeGitHub()
    gh.gists.set('g0', { [SYNC_FILE]: '{"packed":"gzip-base64","data":"AAAA"}' })
    const pc = memoryRepo({ ...empty(), attempts: [makeAttempt('A', 'correct')], cards: [makeCard('A')] })
    const writes = gh.writes()
    await expect(syncWithGist({ fetch: gh.fetch, base: pc, lock: noLock, token: TOKEN, gistId: 'g0', removed: NO_REMOVALS, now: () => new Date() })).rejects.toThrow('壊れています')
    expect(gh.writes()).toBe(writes)
    expect(pc.data.attempts).toHaveLength(1)
  })

  it('Gist のファイルが大きくて頭だけ返ってきたら（1MB超）、raw_url から全部を読む', async () => {
    // 本物は1MBで切る。ここでは200字で切って、同じ動きを確かめる
    const gh = fakeGitHub(200)
    const remote = { ...empty(), attempts: Array.from({ length: 30 }, (_, i) => makeAttempt(`Q${i}`, 'correct')), cards: [] }
    gh.set('g0', { [SYNC_FILE]: buildSyncFile(remote, NO_REMOVALS, new Date()) })
    expect(gh.gists.get('g0')![SYNC_FILE]!.length).toBeGreaterThan(200)
    const phone = memoryRepo({ ...empty(), attempts: [makeAttempt('B', 'wrong')], cards: [makeCard('B')] })

    const result = await syncWithGist({ fetch: gh.fetch, base: phone, lock: noLock, token: TOKEN, gistId: 'g0', removed: NO_REMOVALS, now: () => new Date() })
    expect(result).toMatchObject({ changedLocal: true, pushed: true, read: true })
    expect(gh.rawReads()).toBe(1)
    // 切れた頭だけを読んで「壊れている」としたり、記録を減らしたりしない
    expect(phone.data.attempts).toHaveLength(31)
    expect((await stored(gh, 'g0')).attempts).toHaveLength(31)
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

  it('圧縮して送る設定でも、つなぐ・2台でそろえる・読まずに送る、が同じに働く（docs/plan.md 6章63）', async () => {
    const gh = fakeGitHub()
    const pcBase = memoryRepo({ ...empty(), attempts: [makeAttempt('A', 'correct')], cards: [makeCard('A')] })
    const pc = createGistSync(pcBase, { storage: memoryStorage(), fetch: gh.fetch, autoStart: false, pack: true })
    expect(await pc.connect(TOKEN)).toBeNull()
    expect(isPacked(gh.gists.get('g1')![SYNC_FILE]!)).toBe(true)

    const phoneBase = memoryRepo()
    const phone = createGistSync(phoneBase, { storage: memoryStorage(), fetch: gh.fetch, autoStart: false, pack: true })
    expect(await phone.connect(TOKEN)).toBeNull()
    expect(phoneBase.data.attempts.map((a) => a.questionId)).toEqual(['A'])

    await phone.repo.recordAnswer(makeAttempt('B', 'wrong'), makeCard('B'))
    await phone.syncNow()
    expect(isPacked(gh.gists.get('g1')![SYNC_FILE]!)).toBe(true)
    await pc.syncNow()
    expect(pcBase.data.attempts.map((a) => a.questionId).sort()).toEqual(['A', 'B'])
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

  it('解いた分は印を付けておき、そろえるときに送る。そろえたあとは、変わっていなければ読まない', async () => {
    const gh = fakeGitHub()
    const storage = memoryStorage()
    const pcBase = memoryRepo()
    const pc = createGistSync(pcBase, { storage, fetch: gh.fetch, autoStart: false })
    await pc.connect(TOKEN)
    const reads = gh.reads()
    const writes = gh.writes()

    await pc.syncNow()
    expect([gh.reads(), gh.writes()]).toEqual([reads, writes])

    await pc.repo.recordAnswer(makeAttempt('A', 'correct'), makeCard('A'))
    expect(JSON.parse(storage.getItem('boki2-gist-sync')!).dirty).toBe(true)
    await pc.syncNow()
    expect(gh.reads()).toBe(reads)
    expect(gh.writes()).toBe(writes + 1)
    expect(JSON.parse(storage.getItem('boki2-gist-sync')!).dirty).toBe(false)

    // ほかの端末で解いた分は、版が変わるので読んで入る
    const phoneBase = memoryRepo()
    const phone = createGistSync(phoneBase, { storage: memoryStorage(), fetch: gh.fetch, autoStart: false })
    await phone.connect(TOKEN)
    await phone.repo.recordAnswer(makeAttempt('B', 'wrong'), makeCard('B'))
    await phone.syncNow()
    await pc.syncNow()
    expect(pcBase.data.attempts.map((a) => a.questionId).sort()).toEqual(['A', 'B'])
  })

  it('送っている途中でアプリが止まったら、印は残り、次に開いたときに送る', async () => {
    const gh = fakeGitHub()
    const storage = memoryStorage()
    const phoneBase = memoryRepo()
    // 書き込み（PATCH）が返らない fetch：送っている途中で止められたのと同じ
    const hanging: typeof fetch = (input, init) => (init?.method === 'PATCH' ? new Promise<Response>(() => {}) : gh.fetch(input, init))
    const first = createGistSync(phoneBase, { storage, fetch: gh.fetch, autoStart: false })
    await first.connect(TOKEN)
    const stuck = createGistSync(phoneBase, { storage, fetch: hanging, autoStart: false })
    await stuck.repo.recordAnswer(makeAttempt('A', 'correct'), makeCard('A'))
    void stuck.syncNow()
    await new Promise((r) => setTimeout(r, 0))
    expect(JSON.parse(storage.getItem('boki2-gist-sync')!).dirty).toBe(true)

    // 作り直す（次に開いた）と、送る
    const writes = gh.writes()
    const again = createGistSync(phoneBase, { storage, fetch: gh.fetch, autoStart: false })
    await again.syncNow()
    expect(gh.writes()).toBe(writes + 1)
    expect(JSON.parse(storage.getItem('boki2-gist-sync')!).dirty).toBe(false)
    const pcBase = memoryRepo()
    const pc = createGistSync(pcBase, { storage: memoryStorage(), fetch: gh.fetch, autoStart: false })
    await pc.connect(TOKEN)
    expect(pcBase.data.attempts.map((x) => x.questionId)).toEqual(['A'])
  })

  it('提出した大問・模試は、もう一方の端末の「はじめから解く」で消えない（docs/plan.md 6章90）', async () => {
    const exam: ExamAttempt = {
      uid: 'e1', kind: 'drill', targetId: 'S1-001', revs: {}, attemptNo: 1, startedAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:10:00.000Z', elapsedMs: 600_000, pauses: 0, responses: {},
    }
    const gh = fakeGitHub()
    const pcBase = memoryRepo({ ...empty(), examAttempts: [exam] })
    const phoneBase = memoryRepo()
    const pc = createGistSync(pcBase, { storage: memoryStorage(), fetch: gh.fetch, autoStart: false })
    const phone = createGistSync(phoneBase, { storage: memoryStorage(), fetch: gh.fetch, autoStart: false })
    await pc.connect(TOKEN)
    await phone.connect(TOKEN)
    expect(phoneBase.data.examAttempts).toHaveLength(1)

    // PCで提出し、スマホはそれを受け取らないうちに、途中の記録を消す（消した印のほうが新しい）
    const done = '2026-12-20T00:20:00.000Z'
    await pc.repo.saveExamAttempt({ ...exam, updatedAt: done, finishedAt: done })
    await pc.syncNow()
    await phone.repo.removeExamAttempt('e1')
    await phone.syncNow()
    await pc.syncNow()
    expect(pcBase.data.examAttempts?.map((e) => e.finishedAt)).toEqual([done])
    expect(phoneBase.data.examAttempts?.map((e) => e.finishedAt)).toEqual([done])
    expect((await stored(gh, [...gh.gists.keys()][0]!)).examAttempts).toHaveLength(1)
  })

  it('通信しているあいだに外した疑義の印は、戻ってこない（docs/plan.md 6章90）', async () => {
    const gh = fakeGitHub()
    const pcBase = memoryRepo({ ...empty(), flags: [flag('A', '2026-12-08T00:00:00.000Z')] })
    const phoneBase = memoryRepo()
    const phoneStorage = memoryStorage()
    const pc = createGistSync(pcBase, { storage: memoryStorage(), fetch: gh.fetch, autoStart: false })
    // Gist を読んでいるあいだに、印を外す
    let during: (() => Promise<void>) | null = null
    const slow: typeof fetch = async (input, init) => {
      const res = await gh.fetch(input, init)
      if (during && /\/gists\/[^/]+$/.test(String(input)) && !init?.method) {
        const act = during
        during = null
        await act()
      }
      return res
    }
    const phone = createGistSync(phoneBase, { storage: phoneStorage, fetch: slow, autoStart: false })
    await pc.connect(TOKEN)
    await phone.connect(TOKEN)
    await pc.repo.recordAnswer(makeAttempt('B', 'correct'), makeCard('B'))
    await pc.syncNow()
    during = () => phone.repo.removeFlag('A')
    await phone.syncNow()
    expect(during).toBeNull()
    expect(phoneBase.data.flags).toHaveLength(0)
    await phone.syncNow()
    await pc.syncNow()
    expect(pcBase.data.flags).toHaveLength(0)
  })

  it('返事の来ない通信は、1分で打ち切る。そのあとは、また同期できる（docs/plan.md 6章90）', async () => {
    vi.useFakeTimers()
    try {
      const gh = fakeGitHub()
      let hang = false
      const fetchFn: typeof fetch = (input, init) => (hang ? new Promise<Response>(() => {}) : gh.fetch(input, init))
      const s = createGistSync(memoryRepo(), { storage: memoryStorage(), fetch: fetchFn, autoStart: false })
      await s.connect(TOKEN)
      await s.repo.recordAnswer(makeAttempt('A', 'correct'), makeCard('A'))
      hang = true
      const stuck = s.syncNow()
      await vi.advanceTimersByTimeAsync(59_000)
      expect(s.status().syncing).toBe(true)
      await vi.advanceTimersByTimeAsync(2_000)
      await stuck
      expect(s.status()).toMatchObject({ syncing: false, error: expect.stringContaining('返事がありませんでした') })
      hang = false
      const writes = gh.writes()
      await s.syncNow()
      expect(gh.writes()).toBe(writes + 1)
      expect(s.status().error).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('同期をやめると、つないでいない状態にもどる', async () => {
    const gh = fakeGitHub()
    const s = createGistSync(memoryRepo(), { storage: memoryStorage(), fetch: gh.fetch, autoStart: false })
    await s.connect(TOKEN)
    s.disconnect()
    expect(s.status()).toEqual({ connected: false, syncing: false, lastSyncAt: null, error: null })
  })
})
