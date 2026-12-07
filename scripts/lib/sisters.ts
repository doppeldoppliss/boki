// 姉妹問題の組（data/sisters.json）のチェック。ファイルの読み書きはせず、渡されたデータだけを調べる純粋関数。
// 姉妹問題＝同じ論点を、判断の分かれ目の反対側や別の場面から問う問題（方針書6章34）。
// 問題のスキーマは変えずに、組の情報だけをこのファイルで持つ（組を足しても問題の rev は上がらない）。
import type { Issue, QuestionFile } from './validate'

export const SISTERS_PATH = 'data/sisters.json'
const SISTER_ID = /^SIS-\d{3}$/
const SISTER_KEYS = ['id', 'point', 'questions']

export interface SisterGroup {
  id: string
  /** 何を比べる組か（例：「売却益と売却損」） */
  point: string
  /** 組の問題ID（2つ以上。最初が元の問題） */
  questions: string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

interface QuestionInfo {
  field: string
  topic: string
  status: string
}

/** 問題ファイルから ID → 分野・論点・状態 */
function questionIndex(files: QuestionFile[]): Map<string, QuestionInfo> {
  const byId = new Map<string, QuestionInfo>()
  for (const f of files) {
    if (!Array.isArray(f.data)) continue
    for (const q of f.data) {
      if (!isRecord(q) || typeof q.id !== 'string') continue
      byId.set(q.id, { field: String(q.field), topic: String(q.topic), status: String(q.status) })
    }
  }
  return byId
}

/** 姉妹の組の形と中身を調べる */
export function validateSisters(sisters: unknown, files: QuestionFile[]): Issue[] {
  const issues: Issue[] = []
  const error = (message: string, id?: string) =>
    issues.push({ level: 'error', file: SISTERS_PATH, ...(id !== undefined ? { id } : {}), message })
  const warn = (message: string, id?: string) =>
    issues.push({ level: 'warning', file: SISTERS_PATH, ...(id !== undefined ? { id } : {}), message })

  if (!Array.isArray(sisters)) {
    error('中身が組の配列になっていない')
    return issues
  }
  const questions = questionIndex(files)
  const seenGroups = new Set<string>()
  /** 問題ID → 入っている組 */
  const groupOf = new Map<string, string>()

  sisters.forEach((raw: unknown, index) => {
    if (!isRecord(raw)) {
      error(`${index + 1}組目：組がオブジェクトになっていない`)
      return
    }
    const id = typeof raw.id === 'string' ? raw.id : undefined
    const label = id ?? `${index + 1}組目`
    for (const k of Object.keys(raw)) {
      if (!SISTER_KEYS.includes(k)) error(`知らない項目「${k}」がある`, id)
    }
    if (id === undefined || !SISTER_ID.test(id)) {
      error(`${label}：id の形が正しくない（例：SIS-001）`, id)
    } else if (seenGroups.has(id)) {
      error('組の id が重複している', id)
    } else {
      seenGroups.add(id)
    }
    if (typeof raw.point !== 'string' || raw.point.trim() === '') error('point（何を比べる組か）がない', id)

    if (!Array.isArray(raw.questions) || raw.questions.some((q) => typeof q !== 'string')) {
      error('questions が問題IDの配列になっていない', id)
      return
    }
    const members = raw.questions as string[]
    if (members.length < 2) error('組には問題が2つ以上いる', id)
    if (new Set(members).size !== members.length) error('組の中で同じ問題IDが重複している', id)

    const infos: QuestionInfo[] = []
    for (const qid of members) {
      const info = questions.get(qid)
      if (!info) {
        error(`問題 ${qid} が見つからない（問題は消さずに status を retired にする）`, id)
        continue
      }
      infos.push(info)
      if (info.status === 'retired') warn(`問題 ${qid} は retired（組に残すか確認）`, id)
      const other = groupOf.get(qid)
      if (other !== undefined && other !== label) error(`問題 ${qid} が ${other} にも入っている（1問は1つの組にだけ入れる）`, id)
      else groupOf.set(qid, label)
    }
    if (new Set(infos.map((i) => i.field)).size > 1) error('組が商業簿記と工業簿記にまたがっている', id)
    if (new Set(infos.map((i) => i.topic)).size > 1) warn('組が複数の論点にまたがっている（意図したものか確認）', id)
  })
  return issues
}

/**
 * 前回コミットと比べて、姉妹の組の情報が消えていないかを調べる。
 * 組を消す・組から問題を外すとエラー（組を足す・問題を足すのは自由）。
 */
export function validateSistersAgainstBaseline(current: unknown, baseline: unknown): Issue[] {
  const issues: Issue[] = []
  if (!Array.isArray(baseline)) return issues
  const now = new Map<string, unknown[]>()
  if (Array.isArray(current)) {
    for (const g of current) {
      if (isRecord(g) && typeof g.id === 'string' && Array.isArray(g.questions)) now.set(g.id, g.questions)
    }
  }
  for (const g of baseline) {
    if (!isRecord(g) || typeof g.id !== 'string' || !Array.isArray(g.questions)) continue
    const after = now.get(g.id)
    if (!after) {
      issues.push({ level: 'error', file: SISTERS_PATH, id: g.id, message: '姉妹の組が消えている（組は消さない）' })
      continue
    }
    const lost = g.questions.filter((q) => !after.includes(q))
    if (lost.length > 0) {
      issues.push({
        level: 'error',
        file: SISTERS_PATH,
        id: g.id,
        message: `組から問題が外れている（${lost.join('、')}）。組から問題は外さない`,
      })
    }
  }
  return issues
}
