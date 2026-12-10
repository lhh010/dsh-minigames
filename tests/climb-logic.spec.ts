import { describe, expect, it } from 'vitest'
import {
  HAND_COST, LEVELS, REACH, REST_RATE, STAMINA_MAX, SUMMIT_MS, botMove, createWall,
  canGrab,
  createState, currentWall, grab, handHold, holdById, holdDist, mulberry32, step,
  type ClimbState, type Hold,
} from '../src/client/games/climb/engine.ts'

function findType(state: ClimbState, type: 'jug' | 'pocket' | 'crimp'): Hold {
  const hold = currentWall(state).holds.find((h) => h.type === type && !h.summit)
  if (hold === undefined) throw new Error('missing hold of type ' + type)
  return hold
}

// 直接把双手放到指定岩点上（绕过距离校验，构造体力/判负场景）。
function setHands(state: ClimbState, a: number, b: number): void {
  state.hands = [a, b]
}

// 机器人整局运行：每步 0.4 秒推进，返回最终状态。
function runBot(seed: number): ClimbState {
  const state = createState(mulberry32(seed))
  let seconds = 0
  while (!state.over && seconds < 600) {
    const mv = botMove(state)
    if (mv !== null) {
      const ok = grab(state, mv.hand, mv.targetId)
      if (!ok) throw new Error('bot proposed an illegal grab')
    }
    for (let i = 0; i < 8; i += 1) step(state, 0.05)
    seconds += 0.4
  }
  return state
}

describe('climb logic', () => {
  it('creates three walls with rising height and hands on the start jugs', () => {
    const state = createState(mulberry32(1))
    expect(state.walls.length).toBe(3)
    expect(state.walls[0]!.height).toBe(LEVELS[0]!.height)
    expect(state.walls[1]!.height).toBeGreaterThan(state.walls[0]!.height)
    expect(state.walls[2]!.height).toBeGreaterThan(state.walls[1]!.height)
    expect(state.level).toBe(1)
    expect(state.phase).toBe('climb')
    expect(state.stamina).toBe(STAMINA_MAX)
    const wall = currentWall(state)
    expect(state.hands).toEqual([wall.holds[0]!.id, wall.holds[1]!.id])
    expect(wall.holds[0]!.type).toBe('jug')
  })

  it('every hold chains to a hold below within the reach radius', () => {
    for (let level = 1; level <= 3; level += 1) {
      const wall = createWall(level, mulberry32(100 + level))
      const summit = wall.holds.find((h) => h.summit)!
      for (const h of wall.holds) {
        if (h.y <= 70) continue
        const below = wall.holds.some((p) => p.y < h.y && holdDist(p, h) <= REACH)
        expect(below).toBe(true)
      }
      const near = wall.holds.some((p) => !p.summit && p.y < summit.y && holdDist(p, summit) <= REACH)
      expect(near).toBe(true)
    }
  })

  it('later levels are sparser in holds per unit height', () => {
    const densities: number[] = []
    for (let level = 1; level <= 3; level += 1) {
      const wall = createWall(level, mulberry32(7))
      densities.push(wall.holds.length / wall.height)
    }
    expect(densities[0]!).toBeGreaterThan(densities[1]!)
    expect(densities[1]!).toBeGreaterThan(densities[2]!)
  })

  it('every four consecutive bands contain a rest jug', () => {
    const wall = createWall(2, mulberry32(42))
    const ys = [...new Set(wall.holds.filter((h) => !h.summit).map((h) => h.y))].sort((a, b) => a - b)
    for (let i = 0; i + 3 < ys.length; i += 1) {
      const windowHasJug = wall.holds.some((h) => h.y >= ys[i]! && h.y <= ys[i + 3]! && h.type === 'jug')
      expect(windowHasJug).toBe(true)
    }
  })

  it('grab validates reach distance and phase', () => {
    const state = createState(mulberry32(5))
    const wall = currentWall(state)
    const far = wall.holds.find((h) => holdDist(wall.holds[0]!, h) > REACH)!
    expect(grab(state, 0, far.id)).toBe(false)
    // 相邻排的目标必须可达。
    const near = wall.holds.find((h) => h.y > 70 && holdDist(wall.holds[0]!, h) <= REACH)!
    expect(grab(state, 0, near.id)).toBe(true)
    expect(state.hands[0]).toBe(near.id)
    // 登顶阶段不允许再换手。
    state.phase = 'summit'
    expect(grab(state, 1, near.id)).toBe(false)
    state.phase = 'fall'
    state.over = true
    expect(grab(state, 1, wall.holds[1]!.id)).toBe(false)
  })

  it('stamina drains by hold costs and recovers while resting on a jug', () => {
    const state = createState(mulberry32(5))
    const crimp = findType(state, 'crimp')
    const crimp2 = currentWall(state).holds.find((h) => h.type === 'crimp' && h.id !== crimp.id && holdDist(h, crimp) <= REACH)!
    setHands(state, crimp.id, crimp2.id)
    step(state, 1)
    expect(state.stamina).toBeCloseTo(STAMINA_MAX - HAND_COST.crimp * 2, 0)
    // 双手并到同一个大把手：休息恢复。
    const jug = findType(state, 'jug')
    setHands(state, jug.id, jug.id)
    state.stamina = 50
    step(state, 2)
    expect(state.stamina).toBeCloseTo(50 + REST_RATE * 2, 0)
    // 封顶不超上限。
    state.stamina = 99
    step(state, 2)
    expect(state.stamina).toBe(STAMINA_MAX)
    expect(state.over).toBe(false)
  })

  it('running out of stamina falls and ends the run', () => {
    const state = createState(mulberry32(5))
    const crimp = findType(state, 'crimp')
    setHands(state, crimp.id, crimp.id)
    state.stamina = 5
    for (let i = 0; i < 20 && !state.over; i += 1) step(state, 0.1)
    expect(state.over).toBe(true)
    expect(state.phase).toBe('fall')
    expect(state.stamina).toBe(0)
    const scoreAtFall = state.score
    step(state, 1)
    expect(state.score).toBe(scoreAtFall)
  })

  it('grabbing the summit starts the hang and completing it advances the wall', () => {
    const state = createState(mulberry32(9))
    const wall = currentWall(state)
    const summit = wall.holds.find((h) => h.summit)!
    const below = wall.holds.find((h) => !h.summit && holdDist(h, summit) <= REACH && h.y < summit.y)!
    setHands(state, below.id, below.id)
    state.maxY = below.y
    expect(grab(state, 0, summit.id)).toBe(true)
    expect(state.phase).toBe('summit')
    expect(state.summitMs).toBe(0)
    const scoreBefore = state.score
    step(state, SUMMIT_MS / 1000 + 0.05)
    expect(state.level).toBe(2)
    expect(state.phase).toBe('climb')
    expect(state.stamina).toBe(STAMINA_MAX)
    expect(state.wallId).toBe(2)
    expect(state.score).toBeGreaterThan(scoreBefore)
    expect(currentWall(state).height).toBe(LEVELS[1]!.height)
  })

  it('completing the third summit wins the run', () => {
    const state = createState(mulberry32(11))
    state.level = 3
    state.wallId = 3
    const wall = currentWall(state)
    const summit = wall.holds.find((h) => h.summit)!
    const below = wall.holds.find((h) => !h.summit && holdDist(h, summit) <= REACH && h.y < summit.y)!
    setHands(state, below.id, below.id)
    state.maxY = below.y
    expect(grab(state, 1, summit.id)).toBe(true)
    for (let i = 0; i < 60 && !state.over; i += 1) step(state, 0.05)
    expect(state.over).toBe(true)
    expect(state.phase).toBe('win')
    expect(state.score).toBeGreaterThan(2000)
  })

  it('the greedy bot clears all three walls across three seeds', () => {
    for (const seed of [7, 12345, 999]) {
      const state = runBot(seed)
      expect(state.phase).toBe('win')
      expect(state.over).toBe(true)
      expect(state.score).toBeGreaterThan(2000)
    }
  })

  it('the bot rests instead of falling: stamina never bottoms out', () => {
    const state = createState(mulberry32(12345))
    let minStamina = STAMINA_MAX
    let seconds = 0
    while (!state.over && seconds < 600) {
      const mv = botMove(state)
      if (mv !== null) {
        const ok = grab(state, mv.hand, mv.targetId)
        if (!ok) throw new Error('bot proposed an illegal grab')
      }
      for (let i = 0; i < 8; i += 1) step(state, 0.05)
      minStamina = Math.min(minStamina, state.stamina)
      seconds += 0.4
    }
    expect(state.phase).toBe('win')
    expect(minStamina).toBeGreaterThan(0)
  })
  it('疯狂速点会烧干体力坠落(回归:无脑换手不可行)', () => {
    const s = createState(mulberry32(7))
    let swaps = 0
    let frames = 0
    // 每 0.2s 用交替手抓「可达的最高岩点」——5 次/秒的无脑速点节奏。
    while (!s.over && frames < 60 * 30) {
      if (frames % 12 === 0) {
        const hand = (swaps % 2) as 0 | 1
        const wall = s.walls.find((w) => w.id === s.wallId) ?? s.walls[0]!
        let bestId = -1
        let bestY = -Infinity
        for (const h of wall.holds) {
          if (canGrab(s, hand, h.id) && h.y > bestY) {
            bestY = h.y
            bestId = h.id
          }
        }
        if (bestId >= 0 && grab(s, hand, bestId)) swaps += 1
      }
      step(s, 1 / 60)
      frames += 1
    }
    // 速点在换手动作成本下烧干体力,第一面墙内即坠落,无法通关。
    expect(s.over).toBe(true)
    expect(s.phase).toBe('fall')
    expect(s.level).toBeLessThan(s.walls.length)
    expect(swaps).toBeGreaterThanOrEqual(10)
  })
})
