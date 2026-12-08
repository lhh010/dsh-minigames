import { describe, expect, it } from 'vitest'
import {
  DOUBLE_LEVEL, DOUBLE_MULT, FOOT_ANGLE, LEVEL_COUNT, LEVEL_GOAL, LIVES_PER_PLAYER, OMEGA_BASE,
  createState, footFlash, forwardToFoot, levelForHits, mulberry32, step, tierOmega,
  type JumpRopeState,
} from '../src/client/games/jumprope/engine.ts'

/** 脚下判定角（绳子指向正下方）。 */
const FOOT = FOOT_ANGLE

/** 相位跟随机器人的起跳提前量（rad）。 */
const BOT_LEAD = 0.9

/**
 * 小步（1/120 s）推进到下一次扫脚之后再过 0.05 rad，返回途中事件种类。
 * @param s - 局面。
 * @returns 事件 kind 列表。
 */
function runPastFoot(s: JumpRopeState): string[] {
  const kinds: string[] = []
  const target = s.ropeAngle + forwardToFoot(s.ropeAngle) + 0.05
  let guard = 0
  while (s.ropeAngle < target && guard < 600) {
    for (const e of step(s, 1 / 120, false)) kinds.push(e.kind)
    guard += 1
  }
  return kinds
}

/**
 * 相位跟随机器人：落地且冷却完毕、绳离脚下还差 BOT_LEAD 弧度内就起跳。
 * @param seed - 局面种子。
 * @returns 终局状态与消耗帧数。
 */
function botRun(seed: number): { s: JumpRopeState; frames: number } {
  const s = createState(mulberry32(seed))
  let frames = 0
  while (s.phase === 'playing' && frames < 120000) {
    frames += 1
    const d = forwardToFoot(s.ropeAngle)
    const jump = s.y <= 0 && s.cooldown <= 0 && d <= BOT_LEAD
    step(s, 1 / 60, jump)
  }
  return { s, frames }
}

describe('jumprope logic', () => {
  it('mulberry32 与 createState 同种子完全一致，开局角度在头顶附近', () => {
    const r1 = mulberry32(42)
    const r2 = mulberry32(42)
    expect([r1(), r1(), r1()]).toEqual([r2(), r2(), r2()])
    const a = createState(mulberry32(7))
    const b = createState(mulberry32(7))
    expect({ ...a, rng: 0 }).toEqual({ ...b, rng: 0 })
    // 开局在头顶附近：到第一次扫脚还有接近半圈的反应时间。
    expect(forwardToFoot(a.ropeAngle)).toBeGreaterThan(Math.PI - 0.4)
    expect(a.ropeOmega).toBeGreaterThan(OMEGA_BASE * 0.95)
    expect(a.ropeOmega).toBeLessThan(OMEGA_BASE * 1.05)
    expect(a.phase).toBe('playing')
    expect(a.lives).toEqual([LIVES_PER_PLAYER, LIVES_PER_PLAYER])
  })

  it('只有落地且冷却完毕才起跳；空中/冷却期内的起跳被忽略', () => {
    const s = createState(mulberry32(1))
    step(s, 1 / 60, true)
    expect(s.y).toBeGreaterThan(0)
    expect(s.vy).toBeGreaterThan(0)
    expect(s.cooldown).toBeGreaterThan(0)
    const yAfterFirst = s.y
    step(s, 1 / 60, true) // 空中再按无效
    expect(s.y).toBeGreaterThan(yAfterFirst) // 仍按重力弧线上升
    let guard = 0
    while ((s.y > 0 || s.cooldown > 0) && guard < 2000) {
      step(s, 1 / 120, false)
      guard += 1
    }
    expect(s.y).toBe(0)
    expect(s.cooldown).toBe(0)
    s.cooldown = 0.05 // 冷却期内起跳无效
    step(s, 1 / 120, true)
    expect(s.y).toBe(0)
    s.cooldown = 0
    step(s, 1 / 60, true)
    expect(s.y).toBeGreaterThan(0)
  })

  it('绳扫过脚下时在空中 → 成功 +1，连击与总分同步', () => {
    const s = createState(mulberry32(3))
    s.ropeAngle = FOOT - 0.5
    s.ropeOmega = OMEGA_BASE
    s.y = 60
    s.vy = 0
    const kinds = runPastFoot(s)
    expect(kinds).toContain('hit')
    expect(s.hits).toBe(1)
    expect(s.totalHits).toBe(1)
    expect(s.turn).toBe(0)
    expect(s.phase).toBe('playing')
  })

  it('绳扫过脚下时在地上 → 绊绳：扣 1 命、清连击并换人', () => {
    const s = createState(mulberry32(5))
    s.ropeAngle = FOOT - 0.3
    s.y = 0
    s.vy = 0
    s.hits = 4
    const kinds = runPastFoot(s)
    expect(kinds).toContain('trip')
    expect(s.lives[0]).toBe(LIVES_PER_PLAYER - 1)
    expect(s.turn).toBe(1)
    expect(s.hits).toBe(0)
    expect(s.totalHits).toBe(0)
  })

  it('两名玩家生命耗尽 → over，此后 step 空转不再推进', () => {
    const s = createState(mulberry32(9))
    s.lives = [1, 1]
    s.y = 0
    s.vy = 0
    s.ropeAngle = FOOT - 0.3
    runPastFoot(s) // P0 绊绳，换 P1
    expect(s.turn).toBe(1)
    s.ropeAngle = FOOT - 0.3
    expect(runPastFoot(s)).toContain('over')
    expect(s.phase).toBe('over')
    expect(s.over).toBe(true)
    const angle = s.ropeAngle
    expect(step(s, 0.1, true)).toEqual([])
    expect(s.ropeAngle).toBe(angle)
  })

  it('累计成功达到每关目标 → 升关并按档位提速', () => {
    const s = createState(mulberry32(11))
    s.ropeOmega = OMEGA_BASE
    s.totalHits = LEVEL_GOAL - 1
    s.ropeAngle = FOOT - 0.5
    s.y = 60
    s.vy = 0
    const kinds = runPastFoot(s)
    expect(kinds).toContain('hit')
    expect(kinds).toContain('levelup')
    expect(s.totalHits).toBe(LEVEL_GOAL)
    expect(s.level).toBe(2)
    expect(s.ropeOmega).toBeGreaterThan(OMEGA_BASE)
    expect(s.ropeOmega).toBeLessThan(tierOmega(2) * 1.05)
    expect(s.double).toBe(false)
  })

  it('双摇关：空中过绳一次计 2 分', () => {
    const s = createState(mulberry32(13))
    s.level = DOUBLE_LEVEL
    s.double = true
    s.ropeOmega = tierOmega(DOUBLE_LEVEL)
    s.totalHits = (DOUBLE_LEVEL - 1) * LEVEL_GOAL
    s.ropeAngle = FOOT - 0.5
    s.y = 60
    s.vy = 0
    const kinds = runPastFoot(s)
    expect(kinds).toContain('hit')
    expect(s.hits).toBe(2)
    expect(s.totalHits).toBe((DOUBLE_LEVEL - 1) * LEVEL_GOAL + 2)
  })

  it('总分达到 LEVEL_COUNT * LEVEL_GOAL → win', () => {
    const s = createState(mulberry32(15))
    s.level = LEVEL_COUNT
    s.totalHits = LEVEL_COUNT * LEVEL_GOAL - 1
    s.ropeAngle = FOOT - 0.5
    s.y = 60
    s.vy = 0
    s.ropeOmega = OMEGA_BASE
    expect(runPastFoot(s)).toContain('win')
    expect(s.phase).toBe('win')
  })

  it('footFlash：头顶后渐亮、逼近脚下满强度、上摆半圈为 0', () => {
    const s = createState(mulberry32(17))
    s.ropeAngle = Math.PI * 1.5 + 0.1 // 刚过头顶，进入下摆
    expect(footFlash(s)).toBeGreaterThan(0)
    expect(footFlash(s)).toBeLessThan(0.5)
    s.ropeAngle = FOOT - 0.3 // 逼近脚下
    expect(footFlash(s)).toBe(1)
    s.ropeAngle = FOOT + 0.3 // 上摆半圈（远离脚下）
    expect(footFlash(s)).toBe(0)
  })

  it('相位跟随机器人：3 个种子全部通关且全程不掉命', () => {
    for (const seed of [1, 42, 20260101]) {
      const { s, frames } = botRun(seed)
      expect(frames).toBeLessThan(120000) // 由 win 退出而非超时
      expect(s.phase).toBe('win')
      expect(s.totalHits).toBeGreaterThanOrEqual(LEVEL_COUNT * LEVEL_GOAL)
      expect(s.lives).toEqual([LIVES_PER_PLAYER, LIVES_PER_PLAYER])
    }
  })

  it('tierOmega 随关卡递增且仅末关双摇加倍；levelForHits 封顶', () => {
    for (let l = 1; l < LEVEL_COUNT; l += 1) {
      expect(tierOmega(l + 1)).toBeGreaterThan(tierOmega(l))
    }
    // OMEGA_STEP 未导出：由 tierOmega(2) - OMEGA_BASE 反推档位步长。
    const omegaStep = tierOmega(2) - OMEGA_BASE
    const baseDouble = OMEGA_BASE + (DOUBLE_LEVEL - 1) * omegaStep
    expect(tierOmega(DOUBLE_LEVEL)).toBeCloseTo(baseDouble * DOUBLE_MULT, 6)
    expect(levelForHits(0)).toBe(1)
    expect(levelForHits(LEVEL_GOAL - 1)).toBe(1)
    expect(levelForHits(LEVEL_GOAL)).toBe(2)
    expect(levelForHits(999)).toBe(LEVEL_COUNT)
  })
})
