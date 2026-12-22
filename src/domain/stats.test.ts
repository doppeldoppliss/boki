import { describe, expect, it } from 'vitest'
import {
  RECENT_LIMIT,
  accuracyByField,
  accuracyByPart,
  accuracyByTopic,
  accuracyOf,
  coverageByTopic,
  dueForecast,
  firstAttempts,
  masteryByTopic,
  pastRecordText,
  recentAttemptsByTopic,
  recentMistakes,
  repeatedMisses,
  studyCalendar,
  studyStreak,
  rate,
  recentAttempts,
  summarizeBoxes,
  weakTopics,
} from './stats'
import { makeAttempt, makeCard, makeQuestion } from './testing'

const questions = [
  makeQuestion('F1', { topic: 'fixed-assets' }),
  makeQuestion('F2', { topic: 'fixed-assets' }),
  makeQuestion('S1', { topic: 'securities' }),
  makeQuestion('M1', { topic: 'materials', field: 'industrial' }),
]
const byId = new Map(questions.map((q) => [q.id, q]))

describe('正答率', () => {
  const attempts = [
    makeAttempt('F1', 'correct'),
    makeAttempt('F1', 'wrong'),
    makeAttempt('F2', 'unknown'),
    makeAttempt('S1', 'correct'),
    makeAttempt('M1', 'correct'),
    makeAttempt('GONE', 'correct'), // 問題がなくなった記録
  ]

  it('論点ごとに数える。「わからない」は不正解として数える', () => {
    const result = accuracyByTopic(attempts, byId)
    expect(result.get('fixed-assets')).toEqual({ attempts: 3, correct: 1 })
    expect(result.get('securities')).toEqual({ attempts: 1, correct: 1 })
    expect(result.get('materials')).toEqual({ attempts: 1, correct: 1 })
    expect(result.size).toBe(3)
  })

  it('分野ごとに数える', () => {
    const result = accuracyByField(attempts, byId)
    expect(result.get('commercial')).toEqual({ attempts: 4, correct: 2 })
    expect(result.get('industrial')).toEqual({ attempts: 1, correct: 1 })
  })

  it('rate：解いていなければ null', () => {
    expect(rate({ attempts: 0, correct: 0 })).toBeNull()
    expect(rate({ attempts: 4, correct: 3 })).toBe(0.75)
  })
})

describe('accuracyByPart（大問ごとの正答率）', () => {
  const pool = [
    makeQuestion('P1', { examSection: [1] }),
    makeQuestion('P13', { examSection: [1, 3] }),
    makeQuestion('P4', { examSection: [4], field: 'industrial' }),
  ]
  const ids = new Map(pool.map((q) => [q.id, q]))

  it('2つの大問の練習になる問題は、両方の大問に数える', () => {
    const result = accuracyByPart(
      [makeAttempt('P1', 'correct'), makeAttempt('P13', 'wrong'), makeAttempt('P13', 'correct'), makeAttempt('P4', 'unknown'), makeAttempt('GONE', 'correct')],
      ids,
    )
    expect(result.get('1')).toEqual({ attempts: 3, correct: 2 })
    expect(result.get('3')).toEqual({ attempts: 2, correct: 1 })
    // makeQuestion は択一なので、第4問は(2)に入る
    expect(result.get('4-2')).toEqual({ attempts: 1, correct: 0 })
    expect(result.get('4-1')).toBeUndefined()
    expect(result.get('5')).toBeUndefined()
  })
})

describe('recentAttempts（直近の正答率に使う解答）', () => {
  const at = (questionId: string, result: 'correct' | 'wrong' | 'unknown', day: string, time: string) =>
    makeAttempt(questionId, result, { day, answeredAt: `${day}T${time}:00.000Z` })

  it('同じ問題を同じ日に2回以上解いたら、その日の1回目だけを数える。別の日なら両方数える', () => {
    const attempts = [
      at('F1', 'correct', '2026-12-10', '10:05'), // 同じ日の2回目（解き直し）→ 数えない
      at('F1', 'wrong', '2026-12-10', '10:00'),
      at('F1', 'correct', '2026-12-11', '09:00'), // 別の日 → 数える
      at('F2', 'unknown', '2026-12-10', '10:01'),
    ]
    const recent = recentAttempts(attempts, byId)
    expect(recent.map((a) => [a.questionId, a.result])).toEqual([
      ['F1', 'wrong'],
      ['F2', 'unknown'],
      ['F1', 'correct'],
    ])
    expect(accuracyOf(recent)).toEqual({ attempts: 3, correct: 1 })
  })

  it('新しいほうから limit 回まで。問題がなくなった記録は数えない', () => {
    const attempts = [
      at('F1', 'wrong', '2026-12-08', '10:00'),
      at('F2', 'correct', '2026-12-09', '10:00'),
      at('GONE', 'correct', '2026-12-09', '11:00'),
      at('S1', 'correct', '2026-12-10', '10:00'),
    ]
    expect(recentAttempts(attempts, byId, 2).map((a) => a.questionId)).toEqual(['F2', 'S1'])
  })

  it('上限の初期値は200回', () => {
    expect(RECENT_LIMIT).toBe(200)
    const many = Array.from({ length: 250 }, (_, i) =>
      makeAttempt('F1', 'correct', { day: `D${String(i).padStart(3, '0')}`, answeredAt: `2026-12-10T00:00:00.${String(i).padStart(3, '0')}Z` }),
    )
    expect(recentAttempts(many, byId)).toHaveLength(200)
  })
})

describe('weakTopics', () => {
  it('5回以上解いて正答率70％未満の論点を、正答率の低い順に返す', () => {
    const byTopic = new Map([
      ['a', { attempts: 10, correct: 6 }], // 60％ → 苦手
      ['b', { attempts: 10, correct: 7 }], // 70％ちょうど → 苦手ではない
      ['c', { attempts: 4, correct: 0 }], // 回数が少ない → 判定しない
      ['d', { attempts: 5, correct: 1 }], // 20％ → 苦手
    ])
    expect(weakTopics(byTopic)).toEqual(['d', 'a'])
  })
})

describe('summarizeBoxes', () => {
  it('未着手・箱ごと・習得・今日の復習を数える', () => {
    const cards = new Map(
      [
        makeCard('F1', { box: 1, dueDay: '2026-12-10' }),
        makeCard('F2', { box: 3, dueDay: '2026-12-20' }),
        makeCard('S1', { box: 5, dueDay: '2026-12-01', mastered: true }),
        makeCard('GONE', { box: 1, dueDay: '2026-12-01' }),
      ].map((c) => [c.questionId, c]),
    )
    expect(summarizeBoxes(questions, cards, '2026-12-10')).toEqual({
      unseen: 1,
      boxes: [1, 0, 1, 0, 0],
      mastered: 1,
      due: 1,
    })
  })
})

describe('coverageByTopic（論点ごとの解いた問題の数）', () => {
  it('論点ごとに、問題の数と解いたことのある問題の数を数える', () => {
    const cards = new Map([makeCard('F1'), makeCard('M1'), makeCard('GONE')].map((c) => [c.questionId, c]))
    const result = coverageByTopic(questions, cards)
    expect(result.get('fixed-assets')).toEqual({ solved: 1, total: 2 })
    expect(result.get('securities')).toEqual({ solved: 0, total: 1 })
    expect(result.get('materials')).toEqual({ solved: 1, total: 1 })
    expect(result.size).toBe(3)
  })
})

describe('recentAttemptsByTopic（論点ごとの直近の解答）', () => {
  it('同じ日の解き直しは1回目だけを数え、論点ごとに新しいほうから決めた回数だけ残す', () => {
    const attempts = [
      makeAttempt('F1', 'wrong', { day: '2026-12-01', answeredAt: '2026-12-01T01:00:00.000Z' }),
      makeAttempt('F1', 'correct', { day: '2026-12-01', answeredAt: '2026-12-01T01:05:00.000Z' }), // 同じ日の解き直し
      makeAttempt('F2', 'correct', { day: '2026-12-02', answeredAt: '2026-12-02T01:00:00.000Z' }),
      makeAttempt('F1', 'correct', { day: '2026-12-03', answeredAt: '2026-12-03T01:00:00.000Z' }),
      makeAttempt('S1', 'wrong', { day: '2026-12-01', answeredAt: '2026-12-01T02:00:00.000Z' }),
    ]
    const kept = recentAttemptsByTopic(attempts, byId, 2)
    // fixed-assets は新しい2回（12/2 の F2、12/3 の F1）だけ。古いまちがいは窓の外に出る
    expect(accuracyByTopic(kept, byId).get('fixed-assets')).toEqual({ attempts: 2, correct: 2 })
    expect(accuracyByTopic(kept, byId).get('securities')).toEqual({ attempts: 1, correct: 0 })
    expect(accuracyByTopic(recentAttemptsByTopic(attempts, byId), byId).get('fixed-assets')).toEqual({ attempts: 3, correct: 2 })
  })
})

describe('dueForecast（明日以降の復習）', () => {
  const pool = [makeQuestion('A'), makeQuestion('B'), makeQuestion('C'), makeQuestion('D'), makeQuestion('E', { meta: { ...makeQuestion('E').meta, rev: 2 } })]
  it('明日と7日以内の数を出す。今日の分・習得・修正された問題は入れない', () => {
    const cards = new Map(
      [
        makeCard('A', { dueDay: '2026-12-11' }), // 明日
        makeCard('B', { dueDay: '2026-12-17' }), // 7日後
        makeCard('C', { dueDay: '2026-12-10' }), // 今日
        makeCard('D', { dueDay: '2026-12-18' }), // 8日後
        makeCard('E', { dueDay: '2026-12-11' }), // 修正された（今日の復習に入る）
      ].map((c) => [c.questionId, c]),
    )
    expect(dueForecast(pool, cards, '2026-12-10')).toEqual({ tomorrow: 1, week: 2 })
  })

  it('直前の総ざらいの期間は、明日から復習に入る習得済みの問題も数える（予告と翌日の数を合わせる）', () => {
    // 総ざらいは受験日の14日前（2027-02-27）から。習得済みで長く解いていない問題が入る
    const mastered = [makeQuestion('A'), makeQuestion('B')]
    const cards = new Map(
      [
        makeCard('A', { box: 5, mastered: true, dueDay: '2027-01-10', lastAnsweredAt: '2027-01-10T03:00:00.000Z' }),
        makeCard('B', { box: 5, mastered: true, dueDay: '2027-02-20', lastAnsweredAt: '2027-02-20T03:00:00.000Z' }),
      ].map((c) => [c.questionId, c]),
    )
    expect(dueForecast(mastered, cards, '2027-02-26')).toEqual({ tomorrow: summarizeBoxes(mastered, cards, '2027-02-27').due, week: 1 })
    expect(dueForecast(mastered, cards, '2027-02-26').tomorrow).toBe(1)
    // 総ざらいの前は、習得済みを数えない
    expect(dueForecast(mastered, cards, '2027-02-10')).toEqual({ tomorrow: 0, week: 0 })
  })
})

describe('studyStreak（続けた日数）', () => {
  it('今日まで続いた日を数える。今日まだなら昨日までで数える', () => {
    expect(studyStreak(['2026-12-08', '2026-12-09', '2026-12-10'], '2026-12-10')).toEqual({ days: 3, today: true })
    expect(studyStreak(['2026-12-08', '2026-12-09'], '2026-12-10')).toEqual({ days: 2, today: false })
    expect(studyStreak([], '2026-12-10')).toEqual({ days: 0, today: false })
  })
  it('1日の休みは切れない。2日続けて休む・7日のうちに2回休むと切れる', () => {
    expect(studyStreak(['2026-12-07', '2026-12-09', '2026-12-10'], '2026-12-10').days).toBe(3)
    expect(studyStreak(['2026-12-06', '2026-12-09', '2026-12-10'], '2026-12-10').days).toBe(2)
    // 12/8 と 12/5 の2回休み（あいだが3日）は、近いほうの休みまでで切れる
    expect(studyStreak(['2026-12-03', '2026-12-04', '2026-12-06', '2026-12-07', '2026-12-09', '2026-12-10'], '2026-12-10').days).toBe(4)
    // 休みのあいだが7日以上なら続く
    const days = ['2026-12-01', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-11']
    expect(studyStreak(days, '2026-12-11').days).toBe(9)
  })
})

describe('studyCalendar（学習カレンダー）', () => {
  it('今日をふくむ週までを月曜始まりで並べ、日ごとの回数を数える', () => {
    // 2026-12-10 は木曜
    const weeks = studyCalendar([makeAttempt('A', 'correct', { day: '2026-12-10' }), makeAttempt('B', 'wrong', { day: '2026-12-10' }), makeAttempt('A', 'correct', { day: '2026-11-30' })], '2026-12-10', 2)
    expect(weeks).toHaveLength(2)
    expect(weeks[0]?.[0]).toEqual({ day: '2026-11-30', count: 1, future: false })
    expect(weeks[1]?.[0]?.day).toBe('2026-12-07')
    expect(weeks[1]?.[3]).toEqual({ day: '2026-12-10', count: 2, future: false })
    expect(weeks[1]?.[4]?.future).toBe(true)
  })
})

describe('recentMistakes（まちがいノート）', () => {
  it('直近の日数のうちで、最後の解答がまちがい・わからないの問題を新しい順に出す', () => {
    const attempts = [
      makeAttempt('F1', 'wrong', { day: '2026-12-08', answeredAt: '2026-12-08T01:00:00.000Z' }),
      makeAttempt('F1', 'correct', { day: '2026-12-09', answeredAt: '2026-12-09T01:00:00.000Z' }), // あとで正解
      makeAttempt('F2', 'unknown', { day: '2026-12-09', answeredAt: '2026-12-09T02:00:00.000Z' }),
      makeAttempt('S1', 'wrong', { day: '2026-12-10', answeredAt: '2026-12-10T01:00:00.000Z' }),
      makeAttempt('M1', 'wrong', { day: '2026-11-20', answeredAt: '2026-11-20T01:00:00.000Z' }), // 古い
      makeAttempt('GONE', 'wrong', { day: '2026-12-10', answeredAt: '2026-12-10T02:00:00.000Z' }),
    ]
    expect(recentMistakes(attempts, byId, '2026-12-10')).toEqual([
      { questionId: 'S1', result: 'wrong', day: '2026-12-10' },
      { questionId: 'F2', result: 'unknown', day: '2026-12-09' },
    ])
  })
})

describe('repeatedMisses（くり返しまちがえる問題。docs/plan.md 6章63）', () => {
  const miss = (id: string, day: string, result: 'wrong' | 'unknown' = 'wrong') => makeAttempt(id, result, { day, answeredAt: `${day}T01:00:00.000Z` })
  const ok = (id: string, day: string) => makeAttempt(id, 'correct', { day, answeredAt: `${day}T05:00:00.000Z` })

  it('まちがえた日が3日以上ある問題を、日数の多い順に出す（「わからない」も数える。同じ日は1日）', () => {
    const attempts = [
      miss('F1', '2026-12-01'),
      miss('F1', '2026-12-03', 'unknown'),
      miss('F1', '2026-12-06'),
      miss('F2', '2026-12-01'),
      miss('F2', '2026-12-02'),
      miss('F2', '2026-12-04'),
      miss('F2', '2026-12-08'),
      // 同じ日に3回まちがえても1日
      miss('S1', '2026-12-05'),
      miss('S1', '2026-12-05'),
      miss('S1', '2026-12-05'),
      // 出題をやめた問題は出さない
      miss('GONE', '2026-12-01'),
      miss('GONE', '2026-12-02'),
      miss('GONE', '2026-12-03'),
    ]
    expect(repeatedMisses(attempts, byId)).toEqual([
      { questionId: 'F2', missDays: 4, day: '2026-12-08' },
      { questionId: 'F1', missDays: 3, day: '2026-12-06' },
    ])
  })

  it('最後にまちがえたあと、日を変えて2回正解したら外す（同じ日の解き直し・1回だけの正解では外さない）', () => {
    const three = [miss('F1', '2026-12-01'), miss('F1', '2026-12-03'), miss('F1', '2026-12-06')]
    // まちがえた日のうちの解き直しは、答えを見たあとなので数えない
    expect(repeatedMisses([...three, ok('F1', '2026-12-06')], byId)).toHaveLength(1)
    expect(repeatedMisses([...three, ok('F1', '2026-12-07')], byId)).toHaveLength(1)
    expect(repeatedMisses([...three, ok('F1', '2026-12-07'), ok('F1', '2026-12-07')], byId)).toHaveLength(1)
    expect(repeatedMisses([...three, ok('F1', '2026-12-07'), ok('F1', '2026-12-10')], byId)).toEqual([])
    // そのあとでまた、まちがえたら戻る
    expect(repeatedMisses([...three, ok('F1', '2026-12-07'), ok('F1', '2026-12-10'), miss('F1', '2026-12-20')], byId)).toEqual([
      { questionId: 'F1', missDays: 4, day: '2026-12-20' },
    ])
  })
})

describe('firstAttempts（初見正答率に使う、各問題のはじめての解答）', () => {
  it('問題ごとに、いちばん早い解答だけを古い順に返す。なくなった問題は数えない', () => {
    const a1 = makeAttempt('F1', 'wrong', { answeredAt: '2026-12-01T01:00:00.000Z', day: '2026-11-30' })
    const a2 = makeAttempt('F1', 'correct', { answeredAt: '2026-12-02T01:00:00.000Z', day: '2026-12-01' })
    const b1 = makeAttempt('S1', 'correct', { answeredAt: '2026-11-29T01:00:00.000Z', day: '2026-11-28' })
    const gone = makeAttempt('GONE', 'correct', { answeredAt: '2026-11-01T01:00:00.000Z' })
    // 記録の並びが日時の順でなくても、日時で決める
    expect(firstAttempts([a2, gone, a1, b1], byId)).toEqual([b1, a1])
    expect(accuracyOf(firstAttempts([a2, a1, b1], byId))).toEqual({ attempts: 2, correct: 1 })
  })

  it('問題が修正されて rev が上がっても、はじめての解答は変えない', () => {
    const old = makeAttempt('F2', 'correct', { answeredAt: '2026-12-01T01:00:00.000Z', rev: 1 })
    const revised = makeAttempt('F2', 'wrong', { answeredAt: '2026-12-05T01:00:00.000Z', rev: 2 })
    expect(firstAttempts([revised, old], byId)).toEqual([old])
  })
})

describe('pastRecordText（採点のあとに出す、この問題のこれまでの結果）', () => {
  it('はじめての問題は、そう伝える', () => {
    expect(pastRecordText([], '2026-12-07')).toBe('この問題をはじめて解きました。')
  })

  it('何回目か、これまでの結果を古い順に、前回が何日前かを出す（記録の並びは問わない）', () => {
    const a1 = makeAttempt('F1', 'wrong', { answeredAt: '2026-12-01T01:00:00.000Z', day: '2026-11-30' })
    const a2 = makeAttempt('F1', 'unknown', { answeredAt: '2026-12-03T01:00:00.000Z', day: '2026-12-02' })
    const a3 = makeAttempt('F1', 'correct', { answeredAt: '2026-12-05T01:00:00.000Z', day: '2026-12-05' })
    expect(pastRecordText([a3, a1, a2], '2026-12-07')).toBe('この問題は4回目（これまで ×？○・前回は2日前）')
    expect(pastRecordText([a1], '2026-12-01')).toBe('この問題は2回目（これまで ×・前回は昨日）')
    expect(pastRecordText([a3], '2026-12-05')).toBe('この問題は2回目（これまで ○・前回は今日）')
  })

  it('これまでの結果は新しい5回分まで。それより前があれば「…」を付ける', () => {
    const past = Array.from({ length: 7 }, (_, i) =>
      makeAttempt('F1', i < 2 ? 'wrong' : 'correct', { answeredAt: `2026-12-0${i + 1}T01:00:00.000Z`, day: `2026-12-0${i + 1}` }),
    )
    expect(pastRecordText(past, '2026-12-08')).toBe('この問題は8回目（これまで …○○○○○・前回は昨日）')
  })
})

describe('masteryByTopic（論点ごとの定着度）', () => {
  it('未着手・箱1〜2・箱3〜5・習得に分ける。修正された問題は箱1〜2に数える', () => {
    const pool = [
      makeQuestion('A'),
      makeQuestion('B'),
      makeQuestion('C'),
      makeQuestion('D'),
      makeQuestion('E'),
      makeQuestion('G', { meta: { ...makeQuestion('G').meta, rev: 2 } }),
      makeQuestion('S', { topic: 'securities' }),
    ]
    const cards = new Map([
      ['B', makeCard('B', { box: 1 })],
      ['C', makeCard('C', { box: 2 })],
      ['D', makeCard('D', { box: 3 })],
      ['E', makeCard('E', { box: 5, mastered: true })],
      ['G', makeCard('G', { box: 5, mastered: true, rev: 1 })],
      ['S', makeCard('S', { box: 5 })],
    ])
    const result = masteryByTopic(pool, cards)
    expect(result.get('fixed-assets')).toEqual({ unseen: 1, shaky: 3, settling: 1, mastered: 1 })
    expect(result.get('securities')).toEqual({ unseen: 0, shaky: 0, settling: 1, mastered: 0 })
    expect(result.size).toBe(2)
  })
})
