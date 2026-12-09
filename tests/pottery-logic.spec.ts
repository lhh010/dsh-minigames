import { describe, expect, it } from 'vitest'
import {
  BASE_R, CRACK_MARGIN, CRACK_PENALTY, LEVELS, MAX_R,
  createState, evaluateError, firePiece, generateTarget, mulberry32, step,
} from '../src/client/games/pottery/engine.ts'

const DT = 1 / 60

/** 把第 band 带推到指定半径的快捷方式（推不到就逼近上限）。 */
function setBand(state: ReturnType<typeof createState>, band: number, radius: number): void {
  state.workBand = band
  state.bands[band] = radius
}

/**
 * 机器人：逐带扫描——低于目标就按住外推（只欠 0.3px 即停，绝不越过
 * 裂纹余量），高于目标就松手等自然收缩回落；全带到位就进窑；直到通
 * 关或步数耗尽。用于验证关卡参数可赢。
 */
function runBot(state: ReturnType<typeof createState>, maxSteps: number): void {
  for (let s = 0; s < maxSteps && !state.win && !state.over; s += 1) {
    let need = -1
    for (let i = 0; i < state.bands.length; i += 1) {
      if (Math.abs(state.bands[i]! - state.target[i]!) > 0.4) {
        need = i
        break
      }
    }
    if (need < 0) {
      firePiece(state)
      continue
    }
    step(state, DT, state.bands[need]! < state.target[need]!, need - state.workBand)
  }
}

describe('pottery engine', () => {
  it('按住推进：工作带半径按 PUSH_RATE 增长并夹在 MAX_R', () => {
    const state = createState(mulberry32(1))
    const before = state.bands[0]!
    for (let i = 0; i < 60; i += 1) step(state, DT, true, 0)
    expect(state.bands[0]!).toBeCloseTo(before + 40 * DT * 60, 0)
    // 一路按住顶到上限后不再增长。
    for (let i = 0; i < 600; i += 1) step(state, DT, true, 0)
    expect(state.bands[0]!).toBe(MAX_R)
  })

  it('松手收缩：超目标部分回落到目标为止，低于目标不动', () => {
    const state = createState(mulberry32(2))
    const t = state.target[3]!
    setBand(state, 3, t + 20)
    for (let i = 0; i < 1200; i += 1) step(state, DT, false, 0)
    expect(state.bands[3]!).toBe(t)
    setBand(state, 4, state.target[4]! - 5)
    for (let i = 0; i < 120; i += 1) step(state, DT, false, 0)
    expect(state.bands[4]!).toBe(state.target[4]! - 5)
  })

  it('工作带切换：bandDelta 生效且夹在带数范围内', () => {
    const state = createState(mulberry32(3))
    const n = state.bands.length
    step(state, DT, false, 5)
    expect(state.workBand).toBe(5)
    step(state, DT, false, -100)
    expect(state.workBand).toBe(0)
    step(state, DT, false, 100)
    expect(state.workBand).toBe(n - 1)
  })

  it('推太猛开裂：远超目标后裂纹累积', () => {
    const state = createState(mulberry32(4))
    state.workBand = 0
    // 直接把工作带推过目标 + CRACK_MARGIN。
    const over = state.target[0]! + CRACK_MARGIN + 4
    state.bands[0] = over
    for (let i = 0; i < 60; i += 1) step(state, DT, true, 0)
    expect(state.crack[0]!).toBeGreaterThan(0.3)
    expect(state.crack[1]!).toBe(0)
  })

  it('松劲修复：不按时裂纹按 REPAIR_RATE 衰减到 0', () => {
    const state = createState(mulberry32(5))
    state.crack[0] = 0.8
    for (let i = 0; i < 240; i += 1) step(state, DT, false, 0)
    expect(state.crack[0]!).toBe(0)
  })

  it('误差评估：完美贴合为 0，裂纹按惩罚折算', () => {
    const state = createState(mulberry32(6))
    for (let i = 0; i < state.bands.length; i += 1) state.bands[i] = state.target[i]!
    expect(evaluateError(state)).toBe(0)
    state.crack[0] = 0.5
    expect(evaluateError(state)).toBeCloseTo((0.5 * CRACK_PENALTY) / state.bands.length, 5)
  })

  it('进窑流程：逐件记误差、换目标、三件后过关进下一关', () => {
    const state = createState(mulberry32(7))
    const firstTarget = [...state.target]
    for (let i = 0; i < state.bands.length; i += 1) state.bands[i] = state.target[i]!
    firePiece(state)
    expect(state.fired).toBe(1)
    expect(state.results.length).toBe(1)
    expect(state.results[0]).toBe(0)
    expect(state.score).toBe(100)
    // 换了一件：目标曲线重生成、坯体重置回 BASE_R。
    expect(state.bands.every(r => r === BASE_R)).toBe(true)
    expect(state.target).not.toEqual(firstTarget)
    // 第二、三件同样完美 → 过关进入第 2 关。
    for (let p = 0; p < 2; p += 1) {
      for (let i = 0; i < state.bands.length; i += 1) state.bands[i] = state.target[i]!
      firePiece(state)
    }
    expect(state.level).toBe(2)
    expect(state.over).toBe(false)
    expect(state.win).toBe(false)
  })

  it('失败路径：三件平均误差超阈即 over，step 不再推进', () => {
    const state = createState(mulberry32(8))
    // 每件都保持初始坯体不动（误差最大），连烧三件。
    for (let p = 0; p < 3; p += 1) firePiece(state)
    expect(state.over).toBe(true)
    expect(state.win).toBe(false)
    const frozen = state.bands[0]!
    step(state, DT, true, 0)
    expect(state.bands[0]!).toBe(frozen)
  })

  it('mulberry32 同 seed 目标曲线确定，不同 seed 不同', () => {
    const a = generateTarget(mulberry32(42), 1)
    const b = generateTarget(mulberry32(42), 1)
    const c = generateTarget(mulberry32(43), 1)
    expect(a).toEqual(b)
    expect(a).not.toEqual(c)
  })

  it('机器人可赢：逐带推到目标后停，3 个种子全部通关 5 关', () => {
    for (const seed of [11, 202, 3033]) {
      const state = createState(mulberry32(seed))
      runBot(state, 120000)
      expect(state.over).toBe(false)
      expect(state.win).toBe(true)
      expect(state.level).toBe(5)
      // 每关三件、误差都在阈内。
      expect(state.fired).toBe(3)
      expect(state.results.every(e => e <= LEVELS[4]!.threshold)).toBe(true)
    }
  })
})
