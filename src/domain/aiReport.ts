// AI に読ませて助言をもらうための、学習記録のまとめ（docs/plan.md 6章88）。
// 記録の書き出しファイル（records.ts）は問題のIDしか持たないので、AI に渡しても問題が分からない。
// ここでは、問題文・正解・本人の答え・解説を1つの文章（Markdown）にまとめる。画面から独立した純粋関数
import { formatAmount } from './amount'
import { EXAM_DAY, EXAM_DAY_TENTATIVE } from './examDay'
import { finishedAttempts } from './examFlow'
import { EXAM_PARTS } from './examPart'
import { missedByTopic, partName, scoreSet } from './examScore'
import { formatMinutes } from './examTimer'
import { BOX_INTERVAL_DAYS, FIRST_CORRECT_BOX, addDays, daysBetween, studyDay } from './leitner'
import type { CardState } from './leitner'
import { dailyPace } from './pace'
import type { Attempt, ExamAttempt, Flag } from './records'
import { NO_ENTRY } from './scoring'
import type { JournalLineInput, QuestionResponse } from './scoring'
import { unitAttempts, unitPool } from './sisters'
import type { SisterUnits } from './sisters'
import {
  TOPIC_RECENT_LIMIT,
  accuracyByPart,
  accuracyByTopic,
  accuracyOf,
  coverageByTopic,
  firstAttempts,
  recentAttemptsByTopic,
  repeatedMisses,
  summarizeBoxes,
  weakTopics,
} from './stats'
import type { Accuracy } from './stats'
import type { ExamSet, JournalLine, MockExam, Question, QuestionCore, Topic } from './types'

/** 問題文・正解・本人の答え・解説を付ける問題の数の上限（AI が一度に読める長さに収めるため） */
export const AI_REPORT_MAX_DETAILS = 80
/** 1問につき、本人の答えを並べるまちがいの回数（新しいほうから） */
export const AI_REPORT_MAX_ANSWERS = 3
/** 日ごとの解答を並べる日数（新しいほうから） */
export const AI_REPORT_MAX_DAYS = 31
/** 大問まるごとの記録を並べる数（新しいほうから）。模試は少ないので全部並べる */
export const AI_REPORT_MAX_EXAMS = 20

/** 出題範囲の改定の日（この日からの試験は、改定後の範囲） */
const REVISION_DAY = '2027-04-01'

/** まとめる期間の選択肢（days＝今日をふくむ日数。null＝全期間） */
export const AI_REPORT_PERIODS: readonly { days: number | null; label: string }[] = [
  { days: 1, label: '今日' },
  { days: 3, label: '直近3日' },
  { days: 7, label: '直近7日' },
  { days: 30, label: '直近30日' },
  { days: null, label: '全期間' },
]

export interface AiReportInput {
  attempts: readonly Attempt[]
  cards: ReadonlyMap<string, CardState>
  flags: readonly Flag[]
  examAttempts: readonly ExamAttempt[]
  /** すべての問題（出題をやめた問題・検証待ちもふくむ。記録から問題を引くため） */
  questions: readonly Question[]
  /** いま出題している問題（進み具合の分母） */
  pool: readonly Question[]
  topics: readonly Topic[]
  sets: readonly ExamSet[]
  mocks: readonly MockExam[]
  /** 姉妹問題の組（組は1問と数える。docs/plan.md 6章41） */
  units: SisterUnits
}

export interface AiReportOptions {
  /** 今日の学習日（YYYY-MM-DD） */
  today: string
  /** まちがえた問題をくわしく書く期間（今日をふくむ日数。null＝全期間） */
  days: number | null
  maxDetails?: number
}

export interface AiReport {
  text: string
  /** くわしく書いた問題の数 */
  details: number
  /** 上限をこえて、書かなかった問題の数 */
  omitted: number
}

const FIELD_NAME = { commercial: '商業簿記', industrial: '工業簿記' } as const
const TYPE_NAME = { journal: '仕訳', numeric: '数値', choice: '択一' } as const
const MARK = { correct: '○', wrong: '×', unknown: '？' } as const

/** 2026-12-18 → 12/18 */
const md = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`

function rateText(a: Accuracy | undefined): string {
  if (!a || a.attempts === 0) return '—'
  return `${a.correct}/${a.attempts}（${Math.floor((100 * a.correct) / a.attempts)}％）`
}

function marksText(attempts: readonly Attempt[]): string {
  const count = (r: Attempt['result']) => attempts.filter((a) => a.result === r).length
  return `${attempts.length}回（○${count('correct')} ×${count('wrong')} ？${count('unknown')}）`
}

/** 問題文などの改行を、1行に収める（表・箇条書きをくずさないため） */
const oneLine = (text: string) => text.replace(/\s*\n\s*/g, ' ／ ').trim()

function sideText(lines: readonly JournalLine[]): string {
  return lines.map((l) => `${l.account} ${formatAmount(l.amount)}`).join('、')
}

function inputSideText(lines: readonly JournalLineInput[]): string {
  return lines
    .filter((l) => (l.account !== null && l.account !== '') || l.amount !== null)
    .map((l) => {
      if (l.account === NO_ENTRY) return NO_ENTRY
      return `${l.account === null || l.account === '' ? '（科目なし）' : l.account} ${l.amount === null ? '（金額なし）' : formatAmount(l.amount)}`
    })
    .join('、')
}

/** 正解を文にする */
export function answerText(q: QuestionCore): string {
  if (q.type === 'journal') {
    if (q.answer.debit.length === 0 && q.answer.credit.length === 0) return NO_ENTRY
    return `（借）${sideText(q.answer.debit)} ／（貸）${sideText(q.answer.credit)}`
  }
  if (q.type === 'numeric') {
    return q.answer.values
      .map((v) => `${v.label}：${formatAmount(v.value)}${v.unit ?? ''}${v.direction ? `（${v.direction}）` : ''}`)
      .join('、')
  }
  return q.answer.choice
}

/** 本人の答えを文にする（答えの記録がない・形が合わないときは、その旨） */
export function responseText(q: QuestionCore, response: QuestionResponse | undefined): string {
  if (!response) return '（答えの記録なし）'
  if (response.type !== q.type) return '（答えの形が、今の問題と合わない）'
  if (response.type === 'journal') {
    const debit = inputSideText(response.debit)
    const credit = inputSideText(response.credit)
    if (debit === '' && credit === '') return '（未入力）'
    if (debit === NO_ENTRY && credit === '') return NO_ENTRY
    return `（借）${debit === '' ? '（なし）' : debit} ／（貸）${credit === '' ? '（なし）' : credit}`
  }
  if (response.type === 'numeric' && q.type === 'numeric') {
    return q.answer.values
      .map((v, i) => {
        const input = response.values[i]
        const value = input?.value === null || input?.value === undefined ? '（未入力）' : `${formatAmount(input.value)}${v.unit ?? ''}`
        const direction = v.direction ? `（${input?.direction ?? '向き未選択'}）` : ''
        return `${v.label}：${value}${direction}`
      })
      .join('、')
  }
  if (response.type === 'choice') return response.choice ?? '（未選択）'
  return '（答えの記録なし）'
}

const byAnswered = (x: Attempt, y: Attempt) => (x.answeredAt < y.answeredAt ? -1 : x.answeredAt > y.answeredAt ? 1 : 0)

/** 記録をまとめた文章を作る */
export function buildAiReport(input: AiReportInput, options: AiReportOptions): AiReport {
  const { today, days } = options
  const maxDetails = options.maxDetails ?? AI_REPORT_MAX_DETAILS
  const questionById = new Map(input.questions.map((q) => [q.id, q]))
  const topicById = new Map(input.topics.map((t) => [t.id, t]))
  const topicName = (id: string) => topicById.get(id)?.name ?? id
  const attempts = input.attempts.filter((a) => questionById.has(a.questionId)).sort(byAnswered)
  const from = days === null ? (attempts[0]?.day ?? today) : addDays(today, -(days - 1))
  const inPeriod = attempts.filter((a) => a.day >= from && a.day <= today)
  const periodLabel = AI_REPORT_PERIODS.find((p) => p.days === days)?.label ?? `直近${days}日`
  const out: string[] = []

  // ---- 見出しと、読み方 ----
  const left = daysBetween(today, EXAM_DAY)
  out.push(
    '# 簿記2級 学習記録（AI に読ませる用）',
    '',
    `書き出した日：${today}（学習日。午前4時に日付が変わる）`,
    `くわしく書いた期間：${periodLabel}（${md(from)}〜${md(today)}）`,
    '',
    '## これは何か',
    '',
    `日商簿記2級の演習アプリ（一問一答が中心）の、本人の解答の記録です。本人は簿記の知識がない所から始めて、${EXAM_DAY}${EXAM_DAY_TENTATIVE ? '（仮の日）' : ''}のネット試験を受けます（${left >= 0 ? `あと${left}日` : 'この日はすぎています。3月31日までに受け直す場合があります'}）。`,
    '',
    '- ○＝正解、×＝まちがい、？＝「わからない」を押した（まちがいと同じ扱い）',
    '- ？のときの「本人の答え」は、「わからない」を押した時点で欄に入っていたものです（途中まで入れた答えのことも、答えを入れたうえで自信がなくて押したこともあります）',
    '- 一問一答の金額は、暗算できる小さな数にしてあります（本試験は6〜8けた）',
    `- 復習箱：はじめて解いて正解した問題は、箱${FIRST_CORRECT_BOX}から始まります。次に出る日が来てから正解すると箱が1つ上がり、次に出るまでの日数がのびます（${([1, 2, 3, 4, 5] as const).map((b) => `箱${b}＝${BOX_INTERVAL_DAYS[b]}日後`).join('、')}。箱5で正解すると「習得」）。まちがえると箱1に戻ります。次に出る日より前に解いて正解しても、箱は上がりません`,
    '- 初見＝各問題をはじめて解いたときだけの成績（本番に近い数字）',
    '- 問題のIDは、C-＝商業簿記、I-＝工業簿記',
    `- 「2027年度から範囲外」「2027年度から変更」の印：2027年4月からの出題範囲の改定で、外れる・変わる論点です。${EXAM_DAY < REVISION_DAY ? '本人が受ける試験は改定の前なので、今の形のまま出題範囲に入ります' : '本人が受ける試験は改定のあとです'}`,
    '- かかった時間は記録していません（知らなくてまちがえたのか、急いでまちがえたのかは、この記録からは分かりません）',
    '- アプリでできること：論点や大問をしぼって出題する、復習の対象だけを解く、論点ごとに解く、最近まちがえた問題・くり返しまちがえる問題だけを解き直す',
    '',
    '## お願い',
    '',
    'この記録を読んで、次のことを教えてください。',
    '',
    '1. まちがいの傾向（借方と貸方の逆、科目の取りちがえ、金額の計算、問題文の読み落とし、など。問題のIDを挙げて）',
    '2. 理解が足りていないと思われる論点と、そこで押さえる考え方（簿記の知識がない人にも分かる言葉で）',
    '3. 次の1週間に、どの論点をどの順で練習するとよいか',
    '',
    'アプリの正解や解説がまちがっていると思う問題があれば、そのIDと理由も教えてください。',
    '',
  )

  // ---- 全体の数字 ----
  const studyDays = new Set(attempts.map((a) => a.day))
  const unitQuestions = unitPool(input.pool, input.units)
  const firsts = firstAttempts(unitAttempts(attempts, input.questions, input.units), questionById)
  const boxes = summarizeBoxes(unitQuestions, input.cards, today)
  const pace = dailyPace(unitQuestions, unitAttempts(attempts, input.pool, input.units), today)
  // 全期間を選んだときは、「通算」と同じ数字になるので、期間の列・行は出さない
  const periodCell = (a: Accuracy | undefined) => (days === null ? '' : ` ${rateText(a)} |`)
  const periodHead = days === null ? '' : ` ${periodLabel} |`
  const periodRule = days === null ? '' : '---|'
  out.push('## 全体の数字', '')
  if (attempts.length === 0) {
    out.push('まだ解答の記録がありません。', '')
  } else {
    out.push(
      `- 記録のある期間：${attempts[0]!.day}〜${attempts.at(-1)!.day}（学習した日 ${studyDays.size}日）`,
      `- 通算の解答：${marksText(attempts)}、正答率 ${rateText(accuracyOf(attempts))}`,
      `- 初見の成績：${rateText(accuracyOf(firsts))}`,
      ...(days === null ? [] : [`- ${periodLabel}の解答：${marksText(inPeriod)}、正答率 ${rateText(accuracyOf(inPeriod))}`]),
      `- 学習した日の平均：1日 ${Math.round(attempts.length / studyDays.size)}回`,
    )
    out.push(
      `- 問題の進み：全${unitQuestions.length}問のうち、解いた ${unitQuestions.length - boxes.unseen}問、習得 ${boxes.mastered}問（${boxes.boxes.map((n, i) => `箱${i + 1}：${n}`).join('、')}）`,
      `- 期日の来た復習（全論点）：${boxes.due}問`,
      ...(pace === null ? [] : [
            pace.unsolved === 0
              ? '- 1日の目安：全部の問題を、一度は正解しました（ここからは復習と大問が中心）'
              : `- 1日の目安：まだ一度も正解していない問題が${pace.unsolved}問。${md(pace.deadline)}までに全部を一度は正解する計算で、1日に新しく${pace.target}問を正解する（今日は${pace.done}問）`,
          ]),
      '',
    )
  }

  // ---- 大問ごと ----
  const byPart = accuracyByPart(attempts, questionById)
  const byPartPeriod = accuracyByPart(inPeriod, questionById)
  if (attempts.length > 0) {
    out.push('## 大問ごとの正答率（その大問の練習になる一問一答）', '', `| 大問 | 内容 | 通算 |${periodHead}`, `|---|---|---|${periodRule}`)
    for (const p of EXAM_PARTS) out.push(`| ${p.name} | ${p.summary} | ${rateText(byPart.get(p.id))} |${periodCell(byPartPeriod.get(p.id))}`)
    out.push('')
  }

  // ---- 論点ごと ----
  const byTopic = accuracyByTopic(attempts, questionById)
  const byTopicRecent = accuracyByTopic(recentAttemptsByTopic(attempts, questionById), questionById)
  const byTopicFirst = accuracyByTopic(firsts, questionById)
  const byTopicPeriod = accuracyByTopic(inPeriod, questionById)
  const coverage = coverageByTopic(unitQuestions, input.cards)
  const weak = new Set(weakTopics(byTopicRecent))
  const touched = input.topics.filter((t) => byTopic.has(t.id))
  if (touched.length > 0) {
    out.push(
      '## 論点ごと',
      '',
      `「直近」は、その論点の新しいほうから${TOPIC_RECENT_LIMIT}回まで（同じ日の解き直しは1回目だけ）。「苦手」は、直近の正答率が70％未満で5回以上解いた論点。`,
      '',
      `| 分野 | 論点 | 通算 | 直近 | 初見 | 解いた問題 |${periodHead} 苦手 |`,
      `|---|---|---|---|---|---|${periodRule}---|`,
    )
    for (const t of touched) {
      const c = coverage.get(t.id)
      out.push(
        `| ${FIELD_NAME[t.field]} | ${t.name} | ${rateText(byTopic.get(t.id))} | ${rateText(byTopicRecent.get(t.id))} | ${rateText(byTopicFirst.get(t.id))} | ${c ? `${c.solved}/${c.total}` : '—'} |${periodCell(byTopicPeriod.get(t.id))} ${weak.has(t.id) ? '苦手' : ''} |`,
      )
    }
    out.push('')
    const untouched = input.topics.filter((t) => !byTopic.has(t.id) && coverage.has(t.id))
    if (untouched.length > 0) out.push(`まだ1問も解いていない論点：${untouched.map((t) => t.name).join('、')}`, '')
  }

  // ---- 日ごと ----
  const byDay = new Map<string, Attempt[]>()
  for (const a of inPeriod) byDay.set(a.day, [...(byDay.get(a.day) ?? []), a])
  const dayRows = [...byDay.entries()].sort(([x], [y]) => (x < y ? 1 : -1)).slice(0, AI_REPORT_MAX_DAYS)
  if (dayRows.length > 0) {
    out.push(`## 日ごとの解答（${periodLabel}。新しい順${byDay.size > dayRows.length ? `。学習した${byDay.size}日のうち、新しい${dayRows.length}日だけ` : ''}）`, '')
    for (const [day, list] of dayRows) out.push(`- ${md(day)}：${marksText(list)}`)
    out.push('')
  }

  // ---- まちがえた問題 ----
  const byQuestion = new Map<string, Attempt[]>()
  for (const a of attempts) byQuestion.set(a.questionId, [...(byQuestion.get(a.questionId) ?? []), a])
  const repeated = repeatedMisses(attempts, questionById)
  const repeatedDays = new Map(repeated.map((r) => [r.questionId, r.missDays]))
  const lastMiss = new Map<string, string>()
  for (const a of inPeriod) if (a.result !== 'correct') lastMiss.set(a.questionId, a.answeredAt)
  const newestFirst = (x: string, y: string) => {
    const a = lastMiss.get(x) ?? ''
    const b = lastMiss.get(y) ?? ''
    return a < b ? 1 : a > b ? -1 : x.localeCompare(y)
  }
  // くり返しまちがえている問題は、期間の外でも先に書く（いちばん手当てがいるため）
  const repeatedIds = repeated.map((r) => r.questionId)
  // ほかは論点ごとにまとめ、直近の正答率が低い論点から、1問ずつ順番に取る。
  // 新しい順に上から取ると、数が多いときに直近の数日だけになり、弱い論点の中身が入らないため（2026-12-21。docs/plan.md 6章89）
  const missedOf = new Map<string, string[]>()
  for (const id of lastMiss.keys()) {
    if (repeatedDays.has(id)) continue
    const topic = questionById.get(id)!.topic
    missedOf.set(topic, [...(missedOf.get(topic) ?? []), id])
  }
  for (const list of missedOf.values()) list.sort(newestFirst)
  const topicIndex = new Map(input.topics.map((t, i) => [t.id, i]))
  const recentRate = (topic: string) => {
    const a = byTopicRecent.get(topic)
    return a && a.attempts > 0 ? a.correct / a.attempts : 0
  }
  const topicOrder = [...missedOf.keys()].sort(
    (x, y) => recentRate(x) - recentRate(y) || missedOf.get(y)!.length - missedOf.get(x)!.length || (topicIndex.get(x) ?? 0) - (topicIndex.get(y) ?? 0),
  )
  const room = Math.max(maxDetails - repeatedIds.length, 0)
  const picked = new Set<string>()
  for (let round = 0; picked.size < room; round++) {
    const row = topicOrder.map((topic) => missedOf.get(topic)![round]).filter((id): id is string => id !== undefined)
    if (row.length === 0) break
    for (const id of row) if (picked.size < room) picked.add(id)
  }
  const detailed = [...repeatedIds.slice(0, maxDetails), ...topicOrder.flatMap((topic) => missedOf.get(topic)!.filter((id) => picked.has(id)))]
  const rest = [...repeatedIds.slice(maxDetails), ...topicOrder.flatMap((topic) => missedOf.get(topic)!.filter((id) => !picked.has(id)))]
  const omitted = rest.length
  const leftByTopic = new Map<string, number>()
  for (const id of rest) {
    const topic = questionById.get(id)!.topic
    leftByTopic.set(topic, (leftByTopic.get(topic) ?? 0) + 1)
  }
  const leftText = [...leftByTopic.entries()]
    .sort(([, x], [, y]) => y - x)
    .map(([topic, n]) => `${topicName(topic)} ${n}問`)
    .join('、')

  out.push('## まちがえた問題', '')
  if (detailed.length === 0) {
    out.push(`${periodLabel}にまちがえた問題も、くり返しまちがえている問題もありません。`, '')
  } else {
    out.push(
      `${periodLabel}に1回でもまちがえた（「わからない」をふくむ）問題と、くり返しまちがえている問題（まちがえた日が3日以上で、まだ解けるようになっていない問題。期間の外もふくむ）です。くり返しの問題が先。そのあとは論点ごとにまとめ、直近の正答率が低い論点から並べています（論点の中は、最後にまちがえたのが新しい順）。`,
      omitted > 0
        ? `長くなるので${detailed.length}問までにしました。どの論点からも入るように、論点ごとに1問ずつ順番に選んでいます。ほかに${omitted}問あります（${leftText}）。`
        : `${detailed.length}問です。`,
      '',
    )
    for (const id of detailed) {
      const q = questionById.get(id)!
      const own = byQuestion.get(id) ?? []
      const card = input.cards.get(id)
      const tags = [
        `${topicName(q.topic)}（${FIELD_NAME[q.field]}）`,
        TYPE_NAME[q.type],
        ...(repeatedDays.has(id) ? [`くり返しまちがい（${repeatedDays.get(id)}日）`] : []),
        ...(q.revision2027 === 'removed2027' ? ['2027年度から範囲外'] : q.revision2027 === 'changed2027' ? ['2027年度から変更'] : []),
      ]
      out.push(`### ${id}｜${tags.join('｜')}`, '')
      if (q.context) out.push(`- 資料：${oneLine(q.context)}`)
      out.push(`- 問題：${oneLine(q.question)}`)
      if (q.type === 'choice') out.push(`- 選択肢：${q.choices.join(' ／ ')}`)
      if (q.type === 'journal') out.push(`- 選べた科目：${q.choices.join('、')}`)
      out.push(`- 正解：${answerText(q)}`)
      const misses = own.filter((a) => a.result !== 'correct').slice(-AI_REPORT_MAX_ANSWERS)
      for (const a of misses) {
        const old = a.rev !== q.meta.rev ? '（問題を直す前の版への答え）' : ''
        const answer = a.result !== 'unknown' ? responseText(q, a.response) : a.response ? `「わからない」を押したときの入力：${responseText(q, a.response)}` : '「わからない」'
        out.push(`- 本人の答え（${md(a.day)} ${MARK[a.result]}）${old}：${answer}`)
      }
      out.push(`- これまで：${own.slice(-10).map((a) => `${md(a.day)}${MARK[a.result]}`).join(' ')}${own.length > 10 ? `（新しい10回。全${own.length}回）` : ''}`)
      if (card) out.push(`- 復習箱：${card.mastered ? '習得' : `箱${card.box}（次は ${md(card.dueDay)}）`}`)
      out.push(`- 解説：${oneLine(q.explanation)}`)
      if (q.note.trim() !== '') out.push(`- 補足：${oneLine(q.note)}`)
      out.push('')
    }
  }

  // ---- 疑義の印 ----
  const flags = [...input.flags].filter((f) => questionById.has(f.questionId)).sort((a, b) => b.flaggedAt.localeCompare(a.flaggedAt))
  out.push('## 疑義の印（本人が「問題か正解がおかしいかもしれない」と印を付けた問題）', '')
  if (flags.length === 0) {
    out.push('印の付いた問題は、いまありません。', '')
  } else {
    for (const f of flags) {
      const q = questionById.get(f.questionId)!
      out.push(`- ${f.questionId}（${topicName(q.topic)}）：${oneLine(q.question)} ／ 正解：${answerText(q)}`)
    }
    out.push('')
  }

  // ---- 大問まるごと・模試 ----
  const setById = new Map(input.sets.map((s) => [s.id, s]))
  const mockById = new Map(input.mocks.map((m) => [m.id, m]))
  const finished = finishedAttempts(input.examAttempts).sort((a, b) => (a.finishedAt! < b.finishedAt! ? 1 : -1))
  const drills = finished.filter((e) => e.kind === 'drill')
  const shownDrills = new Set(drills.slice(0, AI_REPORT_MAX_EXAMS))
  const exams = finished.filter((e) => e.kind === 'mock' || shownDrills.has(e))
  out.push('## 大問まるごと・模試（本試験と同じ形・同じ大きさの数字。新しい順）', '')
  if (exams.length === 0) {
    out.push('提出した記録は、まだありません。', '')
  } else {
    out.push(
      `点と時間、落とした欄の論点だけを書いています（問題文は長いので入れていません）。${drills.length > shownDrills.size ? `大問まるごとは${drills.length}回のうち、新しい${shownDrills.size}回だけです。` : ''}`,
      '',
    )
    for (const e of exams) {
      const ids = e.kind === 'mock' ? (mockById.get(e.targetId)?.sets ?? []) : [e.targetId]
      const sets = ids.map((id) => setById.get(id)).filter((s): s is ExamSet => s !== undefined)
      if (sets.length === 0) continue
      const responses = e.atLimit ?? e.responses
      const scores = sets.map((s) => scoreSet(s, responses))
      const points = scores.reduce((sum, s) => sum + s.points, 0)
      const max = scores.reduce((sum, s) => sum + s.maxPoints, 0)
      const minutes = formatMinutes(e.elapsedMs)
      // 解いたあとに問題が直されていたら、点が解いたときとちがうことがある
      const revised = sets.some((s) => (e.revs[s.id] ?? s.meta.rev) !== s.meta.rev)
      const target = (s: ExamSet) => EXAM_PARTS.find((p) => p.id === s.part)?.targetMinutes
      // 模試は、大問ごとの点と時間も書く
      const parts = scores
        .map((s, i) => {
          const ms = e.partMs?.[s.setId]
          return `${partName(s.part)} ${s.points}/${s.maxPoints}点${ms === undefined ? '' : `・${formatMinutes(ms)}`}（目安${target(sets[i]!)}分）`
        })
        .join('、')
      const missed = missedByTopic(sets, scores)
        .map((m) => `${topicName(m.topic)} ${m.count}欄`)
        .join('、')
      const day = md(studyDay(new Date(e.finishedAt!)))
      const name = e.kind === 'mock' ? `模試 ${e.targetId}（${e.attemptNo}回目）` : `大問まるごと ${e.targetId}（${partName(sets[0]!.part)}、${e.attemptNo}回目）`
      const time = e.kind === 'mock' ? `${minutes}。${parts}` : `${minutes}（目安${target(sets[0]!)}分）`
      out.push(
        `- ${day} ${name}：${points}/${max}点、${time}${e.atLimit ? '（制限時間のあとも続けた。点は制限時間のときの答え）' : ''}${revised ? '（解いたあとに問題が直された。点は今の問題で付け直したもの）' : ''}。落とした欄：${missed === '' ? 'なし' : missed}`,
      )
    }
    out.push('')
  }

  return { text: out.join('\n'), details: detailed.length, omitted }
}
