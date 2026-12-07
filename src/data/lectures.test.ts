import { describe, expect, it } from 'vitest'
import topicsJson from '../../data/topics.json'
import { LECTURE_OF_TOPIC } from './lectures'

describe('講義と論点の対応', () => {
  it('すべての論点に講義の章があり、知らない論点はない', () => {
    const ids = topicsJson.map((t) => t.id).sort()
    expect(Object.keys(LECTURE_OF_TOPIC).sort()).toEqual(ids)
  })
})
