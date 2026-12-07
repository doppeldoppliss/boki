// npm run blind-compare：ブラインド解き直しの答えを正解と照合する。
//   npm run blind-compare                        照合して結果を表示するだけ
//   npm run blind-compare -- --write             一致した draft の問題を verified に更新する
//   npm run blind-compare -- --write --include-doubted   解答者の指摘（doubt）が付いた問題も更新する
//   npm run blind-compare -- --answers 別のファイル --by 検証者の名前
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import type { ExamSet, Question, SetQuestion } from '../src/domain/types'
import { compareBlindAnswer, compareBlindCore, describeAnswer, markVerified } from './lib/blind'
import type { BlindAnswer } from './lib/blind'
import { formatQuestionsFile, formatSetFile } from './lib/format'
import { loadData, localToday } from './lib/load'
import { countIssues, formatIssues } from './lib/report'
import { validateData } from './lib/validate'

const { values: args } = parseArgs({
  options: {
    answers: { type: 'string', default: 'blind/answers.json' },
    by: { type: 'string', default: 'claude-blind' },
    write: { type: 'boolean', default: false },
    'include-doubted': { type: 'boolean', default: false },
  },
})

const data = loadData()
const issues = [...data.parseIssues, ...validateData(data)]
if (countIssues(issues).errors > 0) {
  for (const line of formatIssues(issues.filter((i) => i.level === 'error'))) console.log(line)
  console.log('機械チェックのエラーがあります。直してから照合してください（npm run validate）。')
  process.exit(1)
}

let rawAnswers: unknown
try {
  rawAnswers = JSON.parse(readFileSync(path.resolve(args.answers), 'utf8').replace(/^﻿/, ''))
} catch (e) {
  console.log(`${args.answers} が読めません：${e instanceof Error ? e.message : String(e)}`)
  process.exit(1)
}
if (!Array.isArray(rawAnswers)) {
  console.log(`${args.answers} は答えの配列になっていません。`)
  process.exit(1)
}

// 機械チェックを通っているので、中身は Question の形をしている
const questionById = new Map<string, Question>()
for (const file of data.files) {
  for (const q of file.data as Question[]) questionById.set(q.id, q)
}

// 大問セットの中の問い（ID → 問いとセット）
const sets = data.sets.map((f) => f.data as unknown as ExamSet)
const innerById = new Map<string, { q: SetQuestion; set: ExamSet }>()
for (const set of sets) for (const q of set.questions) innerById.set(q.id, { q, set })
/** セットID → 一致した問いの数（確認待ちの指摘があるものは数えない） */
const setMatched = new Map<string, number>()

const today = localToday()
const toVerify = new Set<string>()
const count = { match: 0, mismatch: 0, invalid: 0, stale: 0, unknown: 0, doubted: 0 }
const seen = new Set<string>()

for (const raw of rawAnswers as unknown[]) {
  const blind = raw as BlindAnswer | null
  const id = blind !== null && typeof blind === 'object' && typeof blind.id === 'string' ? blind.id : ''
  const inner = innerById.get(id)
  if (inner && blind !== null) {
    if (seen.has(id)) {
      count.invalid++
      console.log(`[形式不備] ${id}：同じ問いの答えが2回ある`)
      continue
    }
    seen.add(id)
    const result = compareBlindCore(inner.q, inner.set.meta.rev, blind)
    count[result.outcome]++
    if (result.doubt !== undefined) count.doubted++
    if (result.outcome === 'match') {
      const held = result.doubt !== undefined && !args['include-doubted']
      console.log(`[一致]    ${id}${held ? '（解答者の指摘あり。確認するまで verified にしない）' : ''}`)
      if (!held) setMatched.set(inner.set.id, (setMatched.get(inner.set.id) ?? 0) + 1)
    } else if (result.outcome === 'mismatch') {
      console.log(`[不一致]  ${id}`)
      console.log(`  問い：${inner.q.question}`)
      console.log(`  登録してある正解：\n${indent(describeAnswer(inner.q.type, inner.q.answer))}`)
      console.log(`  解答者の答え：\n${indent(describeAnswer(inner.q.type, blind.answer))}`)
    } else {
      console.log(`[${result.outcome === 'stale' ? '版ちがい' : '形式不備'}] ${id}：${result.reason ?? ''}`)
    }
    if (result.doubt !== undefined) console.log(`  解答者の指摘：${result.doubt}`)
    continue
  }
  const q = questionById.get(id)
  if (!q || blind === null) {
    count.unknown++
    console.log(`[不明]    ${id || '（idなし）'}：この id の問題がない`)
    continue
  }
  if (seen.has(id)) {
    count.invalid++
    console.log(`[形式不備] ${id}：同じ問題の答えが2回ある`)
    continue
  }
  seen.add(id)

  const result = compareBlindAnswer(q, blind)
  count[result.outcome]++
  if (result.doubt !== undefined) count.doubted++

  if (result.outcome === 'match') {
    const held = result.doubt !== undefined && !args['include-doubted']
    console.log(`[一致]    ${id}${held ? '（解答者の指摘あり。確認するまで verified にしない）' : ''}`)
    if (q.status === 'draft' && !held) toVerify.add(id)
  } else if (result.outcome === 'mismatch') {
    console.log(`[不一致]  ${id}`)
    console.log(`  問題：${q.question}`)
    console.log(`  登録してある正解：\n${indent(describeAnswer(q.type, q.answer))}`)
    console.log(`  解答者の答え：\n${indent(describeAnswer(q.type, blind.answer))}`)
  } else {
    console.log(`[${result.outcome === 'stale' ? '版ちがい' : '形式不備'}] ${id}：${result.reason ?? ''}`)
  }
  if (result.doubt !== undefined) console.log(`  解答者の指摘：${result.doubt}`)
}

console.log('')
console.log(
  `一致 ${count.match}問、不一致 ${count.mismatch}問、形式不備 ${count.invalid}問、版ちがい ${count.stale}問、不明 ${count.unknown}問（うち解答者の指摘あり ${count.doubted}問）`,
)

// 大問セットは、中の問いが全部一致したものだけ verified にする
const setsToVerify = new Set<string>()
for (const set of sets) {
  const matched = setMatched.get(set.id)
  if (matched === undefined) continue
  const all = matched === set.questions.length
  console.log(`大問セット ${set.id}：問い${set.questions.length}のうち${matched}が一致${all ? '' : '（全部一致しないと verified にしない）'}`)
  if (all && set.status === 'draft') setsToVerify.add(set.id)
}

if (!args.write) {
  if (toVerify.size > 0) {
    console.log(`--write を付けると、一致した draft の ${toVerify.size}問を verified に更新します。`)
  }
  if (setsToVerify.size > 0) {
    console.log(`--write を付けると、大問セット ${[...setsToVerify].join('、')} を verified に更新します。`)
  }
  process.exit(0)
}

if (toVerify.size === 0 && setsToVerify.size === 0) {
  console.log('verified に更新する問題はありません。')
  process.exit(0)
}

const updatedSets = data.sets.map((file) => {
  const set = file.data as unknown as ExamSet
  const touched = setsToVerify.has(set.id)
  return { ...file, touched, data: touched ? markVerified(set, args.by, today) : file.data }
})

const updatedFiles = data.files.map((file) => {
  const questions = file.data as Question[]
  const touched = questions.some((q) => toVerify.has(q.id))
  return {
    ...file,
    touched,
    data: questions.map((q) => (toVerify.has(q.id) ? markVerified(q, args.by, today) : q)),
  }
})

// 書き込む前に、更新後のデータでもう一度機械チェックを通す
const after = validateData({
  accounts: data.accounts,
  topics: data.topics,
  files: updatedFiles,
  sets: updatedSets,
  mocks: data.mocks,
})
if (countIssues(after).errors > 0) {
  for (const line of formatIssues(after.filter((i) => i.level === 'error'))) console.log(line)
  console.log('更新後のデータにエラーが出るため、書き込みを中止しました。')
  process.exit(1)
}

for (const file of updatedFiles) {
  if (!file.touched) continue
  writeFileSync(file.absolutePath, formatQuestionsFile(file.data), 'utf8')
  console.log(`更新：${file.path}`)
}
for (const file of updatedSets) {
  if (!file.touched) continue
  writeFileSync(file.absolutePath, formatSetFile(file.data), 'utf8')
  console.log(`更新：${file.path}`)
}
console.log(
  `${toVerify.size}問と大問セット${setsToVerify.size}本を verified にしました（verifiedBy: ${args.by}、verifiedAt: ${today}）。`,
)

function indent(text: string): string {
  return text
    .split('\n')
    .map((line) => `    ${line}`)
    .join('\n')
}
