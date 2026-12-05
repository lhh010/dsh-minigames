import { describe, expect, it } from 'vitest'
import {
  ANVIL_COOL, COLD_PENALTY, FORGE_HEAT, LEVELS, LEVEL_COUNT, PIECES_PER_LEVEL,
  QUENCH_BONUS, TANK_COOL, createState, hammer, mulberry32, quench,
  quenchBonusNow, quenchOffsetFromCenter, step, strikesOf, type BlacksmithState, type Zone,
} from '../src/client/games/blacksmith/engine.ts'

/** 固定小步长推进,直到终局或步数上限。 */
function drive(state: BlacksmithState, zone: Zone, maxSteps = 20000): void {
  for (let i = 0; i < maxSteps; i += 1) {
    if (state.phase === 'over' || state.phase === 'won') return
    step(state, 0.016, zone)
  }
}

/** 可赢性 bot:加热到带心→铁砧锤→重复→窗口中心淬火。 */
function runBot(seed: number): BlacksmithState {
  const state = createState(mulberry32(seed))
  const dt = 0.016
  for (let i = 0; i < 80000; i += 1) {
    if (state.phase === 'over' || state.phase === 'won') return state
    if (state.phase === 'forging') {
      const zone: Zone = state.temp < state.bandCenter - 0.05 * state.bandHalf ? 'forge' : 'anvil'
      step(state, dt, zone)
      if (state.phase === 'forging' && zone === 'anvil'
        && Math.abs(state.temp - state.bandCenter) <= 0.5 * state.bandHalf) {
        hammer(state)
      }
    } else if (state.phase === 'quench') {
      step(state, dt, 'tank')
      if (state.phase === 'quench' && quenchOffsetFromCenter(state) <= 0.05) quench(state)
    } else {
      step(state, dt, 'anvil')
    }
  }
  return state
}

/** 把工件烧到带心附近(供锤击测试用)。 */
function heatToCenter(state: BlacksmithState): void {
  for (let i = 0; i < 4000 && state.temp < state.bandCenter; i += 1) {
    step(state, 0.016, 'forge')
  }
}

describe('blacksmith logic', () => {
  it('mulberry32 is deterministic per seed and differs across seeds', () => {
    const a = mulberry32(42),
      b = mulberry32(42),
      c = mulberry32(43)
    const seqA = [a(), a(), a()],
      seqB = [b(), b(), b()],
      seqC = [c(), c(), c()]
    expect(seqA).toEqual(seqB)
    expect(seqA).not.toEqual(seqC)
    for (const v of [...seqA, ...seqC]) expect(v).toBeGreaterThanOrEqual(0), expect(v).toBeLessThan(1)
  })

  it('levels scale up: more strikes, narrower band, higher threshold', () => {
    expect(LEVELS.length).toBe(LEVEL_COUNT)
    for (let i = 1; i < LEVELS.length; i += 1) {
      expect(LEVELS[i]!.strikes).toBeGreaterThan(LEVELS[i - 1]!.strikes)
      expect(LEVELS[i]!.width).toBeLessThan(LEVELS[i - 1]!.width)
      expect(LEVELS[i]!.threshold).toBeGreaterThanOrEqual(LEVELS[i - 1]!.threshold)
    }
    for (const spec of LEVELS) expect(spec.threshold).toBeLessThan(0.85)
  })

  it('zone temperature dynamics: forge heats fast, anvil cools slow, tank cools fast', () => {
    const forge = createState(mulberry32(1))
    step(forge, 0.5, 'forge')
    expect(forge.temp).toBeCloseTo(0.2 + FORGE_HEAT * 0.5, 2)
    const anvil = createState(mulberry32(1))
    anvil.temp = 0.8
    step(anvil, 1, 'anvil')
    expect(anvil.temp).toBeCloseTo(0.8 - ANVIL_COOL, 2)
    const tank = createState(mulberry32(1))
    tank.temp = 0.8
    step(tank, 1, 'tank')
    expect(tank.temp).toBeCloseTo(0.8 - TANK_COOL, 2)
  })

  it('hammer is only valid on the anvil during the forging phase', () => {
    const state = createState(mulberry32(2))
    heatToCenter(state)
    step(state, 0.016, 'forge')
    expect(hammer(state)).toBeNull()
    step(state, 0.016, 'tank')
    expect(hammer(state)).toBeNull()
    step(state, 0.016, 'anvil')
    expect(hammer(state)).not.toBeNull()
  })

  it('strike quality peaks at band center and cold strikes add distortion', () => {
    const state = createState(mulberry32(3))
    heatToCenter(state)
    step(state, 0.016, 'anvil')
    const centerScore = hammer(state)
    expect(centerScore!).toBeGreaterThan(0.9)
    // 冷锤:温度远低于工作带。
    const cold = createState(mulberry32(3))
    cold.temp = 0.2
    const d0 = cold.distortion
    const score = hammer(cold)
    expect(score!).toBeLessThan(0.2)
    expect(cold.distortion).toBeCloseTo(d0 + COLD_PENALTY, 6)
  })

  it('N strikes finish the piece and move to the quench phase', () => {
    const state = createState(mulberry32(4))
    const n = strikesOf(state)
    for (let k = 0; k < n; k += 1) {
      heatToCenter(state)
      step(state, 0.016, 'anvil')
      expect(hammer(state)).not.toBeNull()
    }
    expect(state.strike).toBe(n)
    expect(state.phase).toBe('quench')
  })

  it('quench needs the tank zone and rewards window-center timing', () => {
    const state = createState(mulberry32(5))
    for (let k = 0; k < strikesOf(state); k += 1) {
      heatToCenter(state)
      step(state, 0.016, 'anvil')
      hammer(state)
    }
    step(state, 0.016, 'anvil')
    expect(quench(state)).toBeNull()
    // 推进到窗口中心再入水。
    step(state, 0.016, 'tank')
    for (let i = 0; i < 2000 && quenchOffsetFromCenter(state) > 0.05; i += 1) {
      step(state, 0.016, 'tank')
    }
    const bonus = quenchBonusNow(state)
    expect(bonus).toBeGreaterThan(QUENCH_BONUS * 0.6)
    const quality = quench(state)
    expect(quality!).toBeGreaterThan(0.75)
    expect(state.pieceQualities).toHaveLength(1)
    expect(state.score).toBeGreaterThan(75)
  })

  it('sustained overheating cracks the piece and ruins its quality', () => {
    const state = createState(mulberry32(6))
    let cracked = false
    for (let i = 0; i < 4000 && !cracked; i += 1) {
      step(state, 0.016, 'forge')
      if (state.cracked) cracked = true
    }
    expect(cracked).toBe(true)
    expect(state.phase).toBe('result')
    expect(state.pieceQualities[state.pieceQualities.length - 1]).toBe(0)
    drive(state, 'anvil', 2000)
    expect(state.piece).toBe(2)
    expect(state.phase).toBe('forging')
  })

  it('three failed pieces end the game as over', () => {
    const state = createState(mulberry32(7))
    // 全程冷锤:三件质量≈0,低于阈值 → 失败。
    for (let piece = 0; piece < PIECES_PER_LEVEL; piece += 1) {
      for (let k = 0; k < strikesOf(state) + 1; k += 1) {
        step(state, 0.016, 'anvil')
        if (state.phase === 'forging') hammer(state)
      }
      // 结束本件:淬火(窗内外都记低分)。
      for (let i = 0; i < 2000 && state.phase !== 'result'; i += 1) {
        step(state, 0.016, 'tank')
        if (state.phase === 'quench') quench(state)
      }
      drive(state, 'anvil', 2000)
    }
    expect(state.phase).toBe('over')
  })

  it('greedy bot forges and quenches all levels for three seeds', () => {
    for (const seed of [11, 202, 30303]) {
      const state = runBot(seed)
      expect(state.phase).toBe('won')
      expect(state.level).toBe(LEVEL_COUNT)
      expect(state.allQualities.length).toBe(LEVEL_COUNT * PIECES_PER_LEVEL)
      for (const q of state.allQualities) expect(q).toBeGreaterThan(0.5)
      expect(state.score).toBeGreaterThanOrEqual(62)
    }
  })
})
