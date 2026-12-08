import { describe, expect, it } from 'vitest'
import {
  BASE_OMEGA, EDGE_CLEAR, ISLAND_R, SHIP_R, LEVELS, LEVEL_COUNT, LH_CLEAR, LIGHTHOUSE, PORT, PORT_CLEAR, ROCK_GAP,
  VIEW_H, VIEW_W,
  createState, generateRocks, isIlluminated, levelConfig, mulberry32, nearestHazardDist, normAngle, step,
  type LighthouseInput, type LighthouseState, type Ship,
} from '../src/client/games/lighthouse/engine.ts'

const IDLE: LighthouseInput = { left: false, right: false, targetAngle: null }

/** 光束锁死在船的反方向，保证目标船全程不被照亮。 */
function darkLock(ship: Ship): number {
  return Math.atan2(ship.y - LIGHTHOUSE.y, ship.x - LIGHTHOUSE.x) + Math.PI
}

/** 牧羊犬机器人:险情(1.5s 内将撞)时定点照最险的船,否则照离港最近
 * 的船引导进港。危险度按「当前航向的接近时间」计,驶离=安全。 */
function dangerTime(s: LighthouseState, ship: Ship): number {
  let best = Infinity
  const hazards: Array<{ x: number, y: number, r: number }> = s.rocks.map((rk) => ({ x: rk.x, y: rk.y, r: rk.r }))
  hazards.push({ x: LIGHTHOUSE.x, y: LIGHTHOUSE.y, r: ISLAND_R })
  for (const hz of hazards) {
    const dx = hz.x - ship.x
    const dy = hz.y - ship.y
    const dist = Math.hypot(dx, dy) - hz.r - SHIP_R
    if (dist <= 0) return 0
    const closing = (Math.cos(ship.heading) * dx + Math.sin(ship.heading) * dy) / Math.hypot(dx, dy)
    if (closing > 1) {
      const t = dist / closing
      if (t < best) best = t
    }
  }
  return best
}

function botSteer(s: LighthouseState): LighthouseInput {
  let most: Ship | null = null
  let mostT = Infinity
  for (const ship of s.ships) {
    const t = dangerTime(s, ship)
    if (t < mostT) {
      mostT = t
      most = ship
    }
  }
  if (most !== null && mostT < 1.5) {
    return { left: false, right: false, targetAngle: Math.atan2(most.y - LIGHTHOUSE.y, most.x - LIGHTHOUSE.x) }
  }
  let near: Ship | null = null
  let nearD = Infinity
  for (const ship of s.ships) {
    const d = Math.hypot(s.port.x - ship.x, s.port.y - ship.y)
    if (d < nearD) {
      nearD = d
      near = ship
    }
  }
  if (near === null) return { left: false, right: true, targetAngle: null }
  return { left: false, right: false, targetAngle: Math.atan2(near.y - LIGHTHOUSE.y, near.x - LIGHTHOUSE.x) }
}

describe('lighthouse logic', () => {
  it('mulberry32 and state creation are deterministic per seed', () => {
    const a = mulberry32(11)
    const b = mulberry32(11)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
    const s1 = createState(42)
    const s2 = createState(42)
    expect(s1.rocks).toEqual(s2.rocks)
    expect(s1.beamAngle).toBe(s2.beamAngle)
    expect(s1.timeLeft).toBe(s2.timeLeft)
    expect(s1.rocks).not.toEqual(createState(43).rocks)
  })

  it('generated rock fields keep a solvable channel for every level', () => {
    for (let level = 1; level <= LEVEL_COUNT; level += 1) {
      const cfg = levelConfig(level)
      for (let seed = 0; seed < 120; seed += 1) {
        const rocks = generateRocks(mulberry32(seed * 131 + level), level)
        expect(rocks.length).toBe(cfg.rocks)
        for (const r of rocks) {
          expect(r.x).toBeGreaterThanOrEqual(EDGE_CLEAR)
          expect(r.x).toBeLessThanOrEqual(VIEW_W - EDGE_CLEAR)
          expect(r.y).toBeGreaterThanOrEqual(EDGE_CLEAR)
          expect(r.y).toBeLessThanOrEqual(VIEW_H - EDGE_CLEAR)
          expect(Math.hypot(r.x - PORT.x, r.y - PORT.y)).toBeGreaterThanOrEqual(PORT_CLEAR)
          expect(Math.hypot(r.x - LIGHTHOUSE.x, r.y - LIGHTHOUSE.y)).toBeGreaterThanOrEqual(LH_CLEAR)
        }
        for (let i = 0; i < rocks.length; i += 1) {
          for (let j = i + 1; j < rocks.length; j += 1) {
            expect(Math.hypot(rocks[i]!.x - rocks[j]!.x, rocks[i]!.y - rocks[j]!.y)).toBeGreaterThanOrEqual(ROCK_GAP)
          }
        }
      }
    }
  })

  it('levels get strictly harder: faster ships, more rocks, duller beam', () => {
    expect(LEVEL_COUNT).toBe(5)
    for (let i = 1; i < LEVELS.length; i += 1) {
      expect(LEVELS[i]!.speed).toBeGreaterThan(LEVELS[i - 1]!.speed)
      expect(LEVELS[i]!.rocks).toBeGreaterThanOrEqual(LEVELS[i - 1]!.rocks)
      expect(LEVELS[i]!.omegaMax).toBeLessThan(LEVELS[i - 1]!.omegaMax)
      expect(LEVELS[i]!.ships).toBeGreaterThanOrEqual(LEVELS[i - 1]!.ships)
    }
  })

  it('an illuminated ship steers toward the port and closes in', () => {
    const s = createState(7)
    s.rocks = []
    s.ships = []
    s.spawnIn = 1e9
    const ship: Ship = { id: 1, x: 120, y: 110, heading: 0, speed: levelConfig(1).speed }
    const d0 = Math.hypot(s.port.x - ship.x, s.port.y - ship.y)
    s.ships.push(ship)
    // 行为断言:持续照亮下,船应在 12 秒内绕开危险源完成靠泊(纯角度断言
    // 无法刻画绕行灯塔岛的合法航向偏移)。
    let docked = false
    for (let i = 0; i < 60 * 12; i += 1) {
      step(s, 1 / 60, { left: false, right: false, targetAngle: Math.atan2(ship.y - LIGHTHOUSE.y, ship.x - LIGHTHOUSE.x) })
      if (s.dockedTotal > 0) { docked = true; break }
    }
    expect(docked).toBe(true)
    const d1 = Math.hypot(s.port.x - ship.x, s.port.y - ship.y)
    expect(d1).toBeLessThan(d0 - 100)
  })

  it('a dark ship keeps its heading and drifts straight by inertia', () => {
    const s = createState(9)
    s.rocks = []
    s.ships = []
    s.spawnIn = 1e9
    const ship: Ship = { id: 1, x: 480, y: 100, heading: Math.PI, speed: 58 }
    s.ships.push(ship)
    for (let i = 0; i < 120; i += 1) {
      step(s, 1 / 60, { left: false, right: false, targetAngle: darkLock(ship) })
      expect(isIlluminated(s, ship)).toBe(false)
    }
    expect(ship.heading).toBe(Math.PI)
    expect(ship.x).toBeCloseTo(480 - 58 * 2, 5)
    expect(ship.y).toBeCloseTo(100, 5)
  })

  it('a dark ship that hits a rock costs a life; the last life ends the run', () => {
    const s = createState(3)
    s.rocks = []
    s.ships = []
    s.spawnIn = 1e9
    s.beamAngle = Math.PI / 2
    s.rocks.push({ x: 320, y: 150, r: 16, verts: [16, 16, 16, 16, 16, 16, 16, 16] })
    const ship: Ship = { id: 1, x: 320, y: 60, heading: Math.PI / 2, speed: 70 }
    s.ships.push(ship)
    for (let i = 0; i < 240 && s.phase === 'playing'; i += 1) {
      step(s, 1 / 60, { left: false, right: false, targetAngle: darkLock(ship) })
    }
    expect(s.lives).toBe(4 - 1)
    expect(s.ships.some((sh) => sh.id === 1)).toBe(false)

    const s2 = createState(3)
    s2.rocks = []
    s2.ships = []
    s2.spawnIn = 1e9
    s2.beamAngle = Math.PI / 2
    s2.lives = 1
    s2.rocks.push({ x: 320, y: 150, r: 16, verts: [16, 16, 16, 16, 16, 16, 16, 16] })
    s2.ships.push({ id: 1, x: 320, y: 60, heading: Math.PI / 2, speed: 70 })
    for (let i = 0; i < 240 && s2.phase === 'playing'; i += 1) {
      step(s2, 1 / 60, { left: false, right: false, targetAngle: darkLock(s2.ships[0]!) })
    }
    expect(s2.phase).toBe('over')
    expect(s2.over).toBe(true)
    expect(s2.reason).toBe('wreck')
  })

  it('docking ships up to the quota clears the level and advances it', () => {
    const s = createState(5)
    s.rocks = []
    s.ships = []
    s.spawnIn = 1e9
    const cfg = levelConfig(1)
    for (let i = 0; i < cfg.ships; i += 1) {
      s.ships.push({ id: i + 1, x: 320, y: 430, heading: Math.PI / 2, speed: 46 })
    }
    step(s, 1 / 60, IDLE)
    expect(s.docked).toBe(cfg.ships)
    expect(s.dockedTotal).toBe(cfg.ships)
    expect(s.score).toBe(cfg.ships * 100)
    expect(s.phase).toBe('levelClear')
    for (let i = 0; i < 112; i += 1) step(s, 1 / 60, IDLE)
    expect(s.phase).toBe('playing')
    expect(s.level).toBe(2)
    expect(s.rocks.length).toBe(levelConfig(2).rocks)
    expect(s.docked).toBe(0)
    expect(s.ships.length).toBe(0)
    expect(s.timeLeft).toBeGreaterThan(70)
  })

  it('running out of level time fails the run with reason timeout', () => {
    const s = createState(13)
    s.spawnIn = 1e9
    s.timeLeft = 0.5
    step(s, 0.6, IDLE)
    expect(s.phase).toBe('over')
    expect(s.over).toBe(true)
    expect(s.reason).toBe('timeout')
    expect(s.timeLeft).toBe(0)
  })

  it('beam control: keys ramp omega to the clamp, idle falls back, target chases', () => {
    const s = createState(21)
    for (let i = 0; i < 60; i += 1) {
      step(s, 1 / 60, { left: false, right: true, targetAngle: null })
    }
    expect(s.beamOmega).toBe(levelConfig(1).omegaMax)
    for (let i = 0; i < 120; i += 1) step(s, 1 / 60, IDLE)
    expect(s.beamOmega).toBeCloseTo(BASE_OMEGA, 5)
    const s2 = createState(22)
    s2.beamAngle = 0
    for (let i = 0; i < 60; i += 1) {
      step(s2, 1 / 60, { left: false, right: false, targetAngle: Math.PI / 2 })
    }
    expect(Math.abs(normAngle(s2.beamAngle - Math.PI / 2))).toBeLessThan(0.05)
    expect(Math.abs(s2.beamAngle)).toBeLessThanOrEqual(Math.PI)
  })

  it('the greedy bot clears all 5 levels on 3 seeds', () => {
    for (const seed of [20260101, 7, 99]) {
      const s = createState(seed)
      let steps = 0
      while (!s.over && steps < 60 * 400) {
        step(s, 1 / 60, botSteer(s))
        steps += 1
      }
      expect(s.phase).toBe('win')
      expect(s.over).toBe(true)
      expect(s.lives).toBeGreaterThan(0)
      expect(s.dockedTotal).toBe(2 + 3 + 3 + 3 + 4)
    }
  })

  it('clearing the final level wins the whole game', () => {
    const s = createState(5)
    s.level = LEVEL_COUNT
    s.docked = levelConfig(LEVEL_COUNT).ships - 1
    s.rocks = []
    s.ships = []
    s.spawnIn = 1e9
    s.ships.push({ id: 1, x: 320, y: 430, heading: 0, speed: 70 })
    step(s, 1 / 60, IDLE)
    expect(s.phase).toBe('levelClear')
    for (let i = 0; i < 120; i += 1) step(s, 1 / 60, IDLE)
    expect(s.phase).toBe('win')
    expect(s.over).toBe(true)
  })
})
